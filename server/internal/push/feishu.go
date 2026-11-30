package push

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"dinglin/server/internal/domain"
)

const (
	feishuCardBodyLimit = 2000
	feishuResponseLimit = 64 << 10
)

// FeishuRelay forwards selected push events to a Feishu custom bot webhook.
type FeishuRelay struct {
	webhookURL string
	secret     string
	publicURL  string
	client     *http.Client
	now        func() time.Time
}

// NewFeishuRelay validates the webhook configuration and builds a relay.
// An invalid public URL only disables deep links; it never blocks startup.
func NewFeishuRelay(webhookURL, secret, publicURL string, httpClient *http.Client) (*FeishuRelay, error) {
	webhookURL = strings.TrimSpace(webhookURL)
	if webhookURL == "" {
		return nil, errors.New("feishu webhook url is required")
	}
	if u, err := url.Parse(webhookURL); err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return nil, errors.New("feishu webhook url must be an absolute http(s) URL")
	}
	publicURL = strings.TrimRight(strings.TrimSpace(publicURL), "/")
	if publicURL != "" {
		if u, err := url.Parse(publicURL); err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
			publicURL = ""
		}
	}
	if httpClient == nil {
		httpClient = &http.Client{Timeout: 10 * time.Second}
	}
	return &FeishuRelay{
		webhookURL: webhookURL,
		secret:     strings.TrimSpace(secret),
		publicURL:  publicURL,
		client:     httpClient,
		now:        time.Now,
	}, nil
}

// Name identifies the relay in dispatcher lookups.
func (f *FeishuRelay) Name() string { return "feishu" }

// ComputeFeishuSign implements the Feishu v2 custom bot signature.
func ComputeFeishuSign(timestamp int64, secret string) string {
	h := hmac.New(sha256.New, []byte(fmt.Sprintf("%d\n%s", timestamp, secret)))
	h.Write(nil)
	return base64.StdEncoding.EncodeToString(h.Sum(nil))
}

// Send posts an interactive card for the events this relay cares about.
func (f *FeishuRelay) Send(ctx context.Context, msg EventMessage) error {
	card, ok := f.buildCard(msg)
	if !ok {
		return nil
	}
	ts := f.now().Unix()
	payload := map[string]any{
		"msg_type": "interactive",
		"card":     card,
	}
	if f.secret != "" {
		payload["timestamp"] = strconv.FormatInt(ts, 10)
		payload["sign"] = ComputeFeishuSign(ts, f.secret)
	}

	body, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("encode feishu payload: %w", err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, f.webhookURL, bytes.NewReader(body))
	if err != nil {
		return fmt.Errorf("build feishu request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json; charset=utf-8")

	resp, err := f.client.Do(req)
	if err != nil {
		return fmt.Errorf("feishu webhook request failed: %w", err)
	}
	defer resp.Body.Close()

	raw, err := io.ReadAll(io.LimitReader(resp.Body, feishuResponseLimit))
	if err != nil {
		return fmt.Errorf("read feishu response: %w", err)
	}
	var result struct {
		Code          int    `json:"code"`
		StatusCode    int    `json:"StatusCode"`
		Msg           string `json:"msg"`
		StatusMessage string `json:"StatusMessage"`
	}
	if err := json.Unmarshal(raw, &result); err != nil {
		return fmt.Errorf("feishu webhook returned non-JSON response (HTTP %d)", resp.StatusCode)
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("feishu webhook HTTP %d: code=%d msg=%s", resp.StatusCode, result.Code, result.Msg)
	}
	if result.Code != 0 || result.StatusCode != 0 {
		msg := result.Msg
		if msg == "" {
			msg = result.StatusMessage
		}
		return fmt.Errorf("feishu webhook business error: code=%d msg=%s", firstNonZero(result.Code, result.StatusCode), msg)
	}
	return nil
}

func firstNonZero(a, b int) int {
	if a != 0 {
		return a
	}
	return b
}

func (f *FeishuRelay) buildCard(msg EventMessage) (map[string]any, bool) {
	var title, body, link, template string
	switch msg.EventType {
	case "notification.created":
		if msg.Priority == domain.PrioritySilent {
			return nil, false
		}
		title = msg.Title
		body = extractBody(msg)
		template = "blue"
		if msg.Priority == domain.PriorityCritical {
			template = "red"
		}
		if msg.EntityID != "" {
			link = f.deepLink("/?notification=" + url.QueryEscape(msg.EntityID))
		}
	case "schedule.upsert":
		if msg.FCMData["schedule_kind"] != domain.ScheduleKindAlarm || msg.FCMData["schedule_state"] != domain.ScheduleStateRinging {
			return nil, false
		}
		title = msg.Title
		body = extractBody(msg)
		template = "red"
		link = f.deepLink("/?tab=schedules")
	case "feishu.test":
		title = msg.Title
		body = extractBody(msg)
		template = "turquoise"
		link = f.deepLink("/")
	default:
		return nil, false
	}

	title = strings.TrimSpace(title)
	if title == "" {
		title = "Dinglin 通知"
	}
	elements := make([]any, 0, 2)
	if body = strings.TrimSpace(body); body != "" {
		elements = append(elements, map[string]any{
			"tag":     "markdown",
			"content": truncateRunes(body, feishuCardBodyLimit),
		})
	}
	if link != "" {
		elements = append(elements, map[string]any{
			"tag": "action",
			"actions": []any{map[string]any{
				"tag":  "button",
				"type": "primary",
				"url":  link,
				"text": map[string]any{"tag": "plain_text", "content": "在 Dinglin Web 中查看"},
			}},
		})
	}
	return map[string]any{
		"config": map[string]any{"wide_screen_mode": true},
		"header": map[string]any{
			"template": template,
			"title":    map[string]any{"tag": "plain_text", "content": title},
		},
		"elements": elements,
	}, true
}

func (f *FeishuRelay) deepLink(path string) string {
	if f.publicURL == "" {
		return ""
	}
	return f.publicURL + path
}

func extractBody(msg EventMessage) string {
	if b := strings.TrimSpace(msg.FCMData["body"]); b != "" {
		return b
	}
	if len(msg.Data) == 0 {
		return ""
	}
	var payload struct {
		Body string `json:"body"`
	}
	if err := json.Unmarshal(msg.Data, &payload); err == nil {
		return strings.TrimSpace(payload.Body)
	}
	return ""
}

func truncateRunes(s string, limit int) string {
	if utf8.RuneCountInString(s) <= limit {
		return s
	}
	return string([]rune(s)[:limit]) + "…"
}

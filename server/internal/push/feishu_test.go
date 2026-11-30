package push

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"dinglin/server/internal/domain"
	"dinglin/server/internal/store"
)

type feishuCapture struct {
	mu       sync.Mutex
	payloads []map[string]any
	status   int
	body     string
}

func (c *feishuCapture) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	var p map[string]any
	_ = json.NewDecoder(r.Body).Decode(&p)
	c.mu.Lock()
	c.payloads = append(c.payloads, p)
	status, body := c.status, c.body
	c.mu.Unlock()
	if status == 0 {
		status = http.StatusOK
	}
	if body == "" {
		body = `{"code":0,"msg":"success"}`
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_, _ = w.Write([]byte(body))
}

func (c *feishuCapture) count() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return len(c.payloads)
}

func (c *feishuCapture) last(t *testing.T) map[string]any {
	t.Helper()
	c.mu.Lock()
	defer c.mu.Unlock()
	if len(c.payloads) == 0 {
		t.Fatal("no feishu payload captured")
	}
	return c.payloads[len(c.payloads)-1]
}

func cardAndElements(t *testing.T, payload map[string]any) (map[string]any, []any) {
	t.Helper()
	card, ok := payload["card"].(map[string]any)
	if !ok {
		t.Fatalf("missing card object: %#v", payload)
	}
	elements, _ := card["elements"].([]any)
	return card, elements
}

func TestComputeFeishuSign(t *testing.T) {
	const want = "I3DorsRQAITp7wWwxm5u7O9Ca8T+zLwkNSN7C16z0yQ="
	if got := ComputeFeishuSign(1700000000, "my-secret"); got != want {
		t.Fatalf("unexpected signature %q", got)
	}
}

func TestFeishuRelayFilteringAndPayload(t *testing.T) {
	cap := &feishuCapture{}
	srv := httptest.NewServer(cap)
	defer srv.Close()
	relay, err := NewFeishuRelay(srv.URL, "", "https://dinglin.example.com/", nil)
	if err != nil {
		t.Fatalf("new relay: %v", err)
	}
	ctx := context.Background()

	if err := relay.Send(ctx, EventMessage{EventType: "notification.created", Priority: domain.PrioritySilent, Title: "quiet"}); err != nil {
		t.Fatalf("silent send: %v", err)
	}
	if err := relay.Send(ctx, EventMessage{EventType: "notification.deleted", EntityID: "n0"}); err != nil {
		t.Fatalf("deleted send: %v", err)
	}
	if cap.count() != 0 {
		t.Fatalf("silent or unrelated event was forwarded")
	}

	if err := relay.Send(ctx, EventMessage{
		EventType: "notification.created",
		EntityID:  "n1",
		Priority:  domain.PriorityNormal,
		Title:     "Deploy done",
		FCMData:   map[string]string{"body": "Build finished"},
	}); err != nil {
		t.Fatalf("normal send: %v", err)
	}
	payload := cap.last(t)
	if payload["msg_type"] != "interactive" {
		t.Fatalf("unexpected msg_type %v", payload["msg_type"])
	}
	if _, ok := payload["sign"]; ok {
		t.Fatal("sign must be omitted without secret")
	}
	card, elements := cardAndElements(t, payload)
	header := card["header"].(map[string]any)
	if header["template"] != "blue" {
		t.Fatalf("unexpected template %v", header["template"])
	}
	title := header["title"].(map[string]any)
	if title["tag"] != "plain_text" || title["content"] != "Deploy done" {
		t.Fatalf("unexpected header title %#v", title)
	}
	if len(elements) != 2 {
		t.Fatalf("expected markdown + action, got %d", len(elements))
	}
	markdown := elements[0].(map[string]any)
	if markdown["tag"] != "markdown" || markdown["content"] != "Build finished" {
		t.Fatalf("unexpected markdown %#v", markdown)
	}
	action := elements[1].(map[string]any)
	button := action["actions"].([]any)[0].(map[string]any)
	if button["url"] != "https://dinglin.example.com/?notification=n1" {
		t.Fatalf("unexpected deep link %v", button["url"])
	}
	if button["text"].(map[string]any)["tag"] != "plain_text" {
		t.Fatalf("button text must be a plain_text object: %#v", button["text"])
	}

	if err := relay.Send(ctx, EventMessage{EventType: "notification.created", EntityID: "n2", Priority: domain.PriorityCritical, Title: "Critical"}); err != nil {
		t.Fatalf("critical send: %v", err)
	}
	card, elements = cardAndElements(t, cap.last(t))
	if card["header"].(map[string]any)["template"] != "red" {
		t.Fatal("critical notification must use red template")
	}
	if len(elements) != 1 || elements[0].(map[string]any)["tag"] != "action" {
		t.Fatalf("empty body must omit markdown: %#v", elements)
	}

	if err := relay.Send(ctx, EventMessage{
		EventType: "schedule.upsert",
		EntityID:  "s1",
		Title:     "Wake up",
		FCMData:   map[string]string{"schedule_kind": domain.ScheduleKindAlarm, "schedule_state": domain.ScheduleStateRinging, "body": "Get up"},
	}); err != nil {
		t.Fatalf("alarm send: %v", err)
	}
	card, elements = cardAndElements(t, cap.last(t))
	if card["header"].(map[string]any)["template"] != "red" {
		t.Fatal("ringing alarm must use red template")
	}
	button = elements[1].(map[string]any)["actions"].([]any)[0].(map[string]any)
	if button["url"] != "https://dinglin.example.com/?tab=schedules" {
		t.Fatalf("unexpected schedule link %v", button["url"])
	}
	before := cap.count()
	if err := relay.Send(ctx, EventMessage{EventType: "schedule.upsert", FCMData: map[string]string{"schedule_kind": domain.ScheduleKindAlarm, "schedule_state": domain.ScheduleStateActive}}); err != nil {
		t.Fatalf("active schedule send: %v", err)
	}
	if cap.count() != before {
		t.Fatal("non-ringing schedule must not be forwarded")
	}

	if err := relay.Send(ctx, EventMessage{EventType: "feishu.test", Title: "Dinglin 飞书推送测试", FCMData: map[string]string{"body": "ok"}}); err != nil {
		t.Fatalf("test send: %v", err)
	}
	card, _ = cardAndElements(t, cap.last(t))
	if card["header"].(map[string]any)["template"] != "turquoise" {
		t.Fatal("feishu.test must use turquoise template")
	}
}

func TestFeishuRelaySignatureAndFallbackTitle(t *testing.T) {
	cap := &feishuCapture{}
	srv := httptest.NewServer(cap)
	defer srv.Close()
	relay, err := NewFeishuRelay(srv.URL, "s3cret", "not-a-url", nil)
	if err != nil {
		t.Fatalf("new relay: %v", err)
	}
	if err := relay.Send(context.Background(), EventMessage{EventType: "notification.created", Priority: domain.PriorityNormal, FCMData: map[string]string{"body": "hello"}}); err != nil {
		t.Fatalf("send: %v", err)
	}
	payload := cap.last(t)
	ts, err := strconv.ParseInt(payload["timestamp"].(string), 10, 64)
	if err != nil {
		t.Fatalf("bad timestamp: %v", err)
	}
	if payload["sign"] != ComputeFeishuSign(ts, "s3cret") {
		t.Fatal("signature does not match computed value")
	}
	card, elements := cardAndElements(t, payload)
	if card["header"].(map[string]any)["title"].(map[string]any)["content"] != "Dinglin 通知" {
		t.Fatal("expected fallback title")
	}
	if len(elements) != 1 {
		t.Fatalf("invalid public URL must omit action button, got %d elements", len(elements))
	}
}

func TestFeishuRelayErrors(t *testing.T) {
	cases := []struct {
		name    string
		status  int
		body    string
		wantSub string
	}{
		{"business", http.StatusOK, `{"code":19021,"msg":"sign match fail"}`, "19021"},
		{"non-json", http.StatusOK, "<html>proxy error</html>", "non-JSON"},
		{"http-error", http.StatusBadGateway, `{"code":1,"msg":"upstream"}`, "HTTP 502"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			cap := &feishuCapture{status: tc.status, body: tc.body}
			srv := httptest.NewServer(cap)
			defer srv.Close()
			relay, err := NewFeishuRelay(srv.URL, "", "", nil)
			if err != nil {
				t.Fatalf("new relay: %v", err)
			}
			err = relay.Send(context.Background(), EventMessage{EventType: "feishu.test", Title: "t"})
			if err == nil || !strings.Contains(err.Error(), tc.wantSub) {
				t.Fatalf("expected error containing %q, got %v", tc.wantSub, err)
			}
		})
	}
}

type recordingRelay struct {
	name string
	ch   chan EventMessage
	err  error
}

func (r *recordingRelay) Name() string { return r.name }

func (r *recordingRelay) Send(_ context.Context, msg EventMessage) error {
	r.ch <- msg
	return r.err
}

func TestDispatcherRelayFanoutAndNilSafety(t *testing.T) {
	st, err := store.Open(filepath.Join(t.TempDir(), "relay.db"))
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	defer st.Close()
	ctx := context.Background()
	if err := st.Migrate(ctx); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	hub := NewWSHub(st)
	disp := NewDispatcher(st, hub, nil)
	rec := &recordingRelay{name: "feishu", ch: make(chan EventMessage, 4)}
	disp.SetRelays(rec)
	if !disp.HasRelay("feishu") || disp.HasRelay("other") {
		t.Fatal("HasRelay mismatch")
	}
	disp.Broadcast(ctx, EventMessage{EventType: "notification.created", Title: "hi"})
	disp.Wait()
	select {
	case msg := <-rec.ch:
		if msg.Title != "hi" {
			t.Fatalf("unexpected relay message %+v", msg)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("relay did not receive broadcast")
	}
	if err := disp.TestRelay(ctx, "missing", EventMessage{}); !errors.Is(err, ErrRelayNotConfigured) {
		t.Fatalf("expected ErrRelayNotConfigured, got %v", err)
	}
	if err := disp.TestRelay(ctx, "feishu", EventMessage{EventType: "feishu.test", Title: "t"}); err != nil {
		t.Fatalf("test relay: %v", err)
	}
	select {
	case <-rec.ch:
	case <-time.After(2 * time.Second):
		t.Fatal("TestRelay did not deliver")
	}

	var nilDisp *Dispatcher
	nilDisp.Broadcast(ctx, EventMessage{EventType: "notification.created"})
	nilDisp.SetRelays()
	if nilDisp.HasRelay("feishu") {
		t.Fatal("nil dispatcher must not report relays")
	}
	if err := nilDisp.TestRelay(ctx, "feishu", EventMessage{}); !errors.Is(err, ErrRelayNotConfigured) {
		t.Fatalf("expected ErrRelayNotConfigured from nil dispatcher, got %v", err)
	}
	nilDisp.Wait()
}

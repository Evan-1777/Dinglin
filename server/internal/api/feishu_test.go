package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"sync"
	"testing"

	"dinglin/server/internal/auth"
	"dinglin/server/internal/callback"
	"dinglin/server/internal/config"
	"dinglin/server/internal/notify"
	"dinglin/server/internal/push"
	"dinglin/server/internal/schedule"
	"dinglin/server/internal/store"
)

type feishuStub struct {
	mu    sync.Mutex
	cards []map[string]any
	code  int
	msg   string
}

func (f *feishuStub) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	var payload map[string]any
	_ = json.NewDecoder(r.Body).Decode(&payload)
	f.mu.Lock()
	f.cards = append(f.cards, payload)
	code, msg := f.code, f.msg
	f.mu.Unlock()
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"code": code, "msg": msg})
}

func (f *feishuStub) snapshot() ([]map[string]any, int) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]map[string]any(nil), f.cards...), f.code
}

func setupFeishuAPI(t *testing.T, webhookURL string) http.Handler {
	t.Helper()
	st, err := store.Open(filepath.Join(t.TempDir(), "feishu.db"))
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	t.Cleanup(func() { _ = st.Close() })
	if err := st.Migrate(context.Background()); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	cfg := config.Config{MasterKey: "master-key", RetentionDays: 30}
	authenticator := auth.New(st, cfg.MasterKey)
	hub := push.NewWSHub(st)
	disp := push.NewDispatcher(st, hub, nil)
	if webhookURL != "" {
		relay, err := push.NewFeishuRelay(webhookURL, "test-secret", "https://dinglin.example.com", nil)
		if err != nil {
			t.Fatalf("new relay: %v", err)
		}
		disp.SetRelays(relay)
	}
	notifySvc := notify.NewService(st, disp)
	schedSvc := schedule.NewService(st, notifySvc, disp)
	cbSvc := callback.NewService(st, notifySvc, schedSvc, disp, cfg.RetentionDays)
	srv := NewServer(cfg, st, authenticator)
	srv.RegisterNotificationRoutes(notifySvc)
	srv.RegisterSyncAndPushRoutes(hub, disp)
	srv.RegisterScheduleRoutes(schedSvc)
	srv.RegisterReceiptRoutes(cbSvc, notifySvc)
	return srv.Handler()
}

func TestFeishuChannelStatusAndUnauthorizedTest(t *testing.T) {
	h := setupFeishuAPI(t, "")

	rr := doJSON(t, h, http.MethodGet, "/api/v1/settings", "master-key", nil)
	if rr.Code != http.StatusOK {
		t.Fatalf("settings: %d %s", rr.Code, rr.Body.String())
	}
	var snapshot struct {
		Channels struct {
			FeishuEnabled bool `json:"feishu_enabled"`
		} `json:"channels"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &snapshot)
	if snapshot.Channels.FeishuEnabled {
		t.Fatal("feishu should be disabled without configuration")
	}

	if rr := doJSON(t, h, http.MethodPost, "/api/v1/channels/feishu/test", "", nil); rr.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", rr.Code)
	}
	rr = doJSON(t, h, http.MethodPost, "/api/v1/channels/feishu/test", "master-key", nil)
	if rr.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d: %s", rr.Code, rr.Body.String())
	}
	if !json.Valid(rr.Body.Bytes()) {
		t.Fatalf("invalid error body: %s", rr.Body.String())
	}
}

func TestFeishuChannelEnabledTestAndUpstreamFailure(t *testing.T) {
	stub := &feishuStub{}
	feishuSrv := httptest.NewServer(stub)
	defer feishuSrv.Close()
	h := setupFeishuAPI(t, feishuSrv.URL)

	rr := doJSON(t, h, http.MethodGet, "/api/v1/settings", "master-key", nil)
	var snapshot struct {
		Channels struct {
			FeishuEnabled bool `json:"feishu_enabled"`
		} `json:"channels"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &snapshot)
	if !snapshot.Channels.FeishuEnabled {
		t.Fatal("feishu should be enabled")
	}

	rr = doJSON(t, h, http.MethodPost, "/api/v1/channels/feishu/test", "master-key", nil)
	if rr.Code != http.StatusOK {
		t.Fatalf("test push: %d %s", rr.Code, rr.Body.String())
	}
	cards, _ := stub.snapshot()
	if len(cards) != 1 {
		t.Fatalf("expected one card, got %d", len(cards))
	}
	card := cards[0]["card"].(map[string]any)
	header := card["header"].(map[string]any)
	if header["title"].(map[string]any)["content"] != "Dinglin 飞书推送测试" {
		t.Fatalf("unexpected card title %#v", header["title"])
	}
	if cards[0]["sign"] == nil || cards[0]["timestamp"] == nil {
		t.Fatal("configured secret must add sign and timestamp")
	}

	stub.mu.Lock()
	stub.code = 19021
	stub.msg = "sign match fail"
	stub.mu.Unlock()
	rr = doJSON(t, h, http.MethodPost, "/api/v1/channels/feishu/test", "master-key", nil)
	if rr.Code != http.StatusBadGateway {
		t.Fatalf("expected 502, got %d: %s", rr.Code, rr.Body.String())
	}
}

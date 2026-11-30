package config

import "testing"

func TestLoadRequiresMasterKey(t *testing.T) {
	t.Setenv("DINGLIN_MASTER_KEY", "")
	if _, err := Load(nil); err == nil {
		t.Fatal("expected missing master key error")
	}
}

func TestLoadDefaultsAndFeishuEnv(t *testing.T) {
	t.Setenv("DINGLIN_MASTER_KEY", "master")
	t.Setenv("DINGLIN_FEISHU_WEBHOOK_URL", " https://open.feishu.cn/open-apis/bot/v2/hook/abc ")
	t.Setenv("DINGLIN_FEISHU_SECRET", " s3cret ")
	cfg, err := Load(nil)
	if err != nil {
		t.Fatalf("load: %v", err)
	}
	if cfg.FeishuWebhookURL != "https://open.feishu.cn/open-apis/bot/v2/hook/abc" {
		t.Fatalf("unexpected webhook %q", cfg.FeishuWebhookURL)
	}
	if cfg.FeishuSecret != "s3cret" {
		t.Fatalf("unexpected secret %q", cfg.FeishuSecret)
	}
	if cfg.RetentionDays != 30 {
		t.Fatalf("unexpected retention %d", cfg.RetentionDays)
	}
}

func TestLoadFeishuFlagsOverrideEnv(t *testing.T) {
	t.Setenv("DINGLIN_MASTER_KEY", "master")
	t.Setenv("DINGLIN_FEISHU_WEBHOOK_URL", "https://env.example.com/hook")
	t.Setenv("DINGLIN_FEISHU_SECRET", "env-secret")
	cfg, err := Load([]string{
		"--feishu-webhook-url", "http://127.0.0.1:9000/hook",
		"--feishu-secret", "cli-secret",
	})
	if err != nil {
		t.Fatalf("load: %v", err)
	}
	if cfg.FeishuWebhookURL != "http://127.0.0.1:9000/hook" || cfg.FeishuSecret != "cli-secret" {
		t.Fatalf("flags did not override env: %+v", cfg)
	}
}

func TestLoadRejectsInvalidFeishuWebhook(t *testing.T) {
	t.Setenv("DINGLIN_MASTER_KEY", "master")
	for _, raw := range []string{"ftp://x", "not-a-url", "https://"} {
		if _, err := Load([]string{"--feishu-webhook-url", raw}); err == nil {
			t.Fatalf("expected invalid webhook error for %q", raw)
		}
	}
}

func TestLoadSecretWithoutWebhookStaysDisabled(t *testing.T) {
	t.Setenv("DINGLIN_MASTER_KEY", "master")
	t.Setenv("DINGLIN_FEISHU_WEBHOOK_URL", "")
	t.Setenv("DINGLIN_FEISHU_SECRET", "lonely-secret")
	cfg, err := Load(nil)
	if err != nil {
		t.Fatalf("load: %v", err)
	}
	if cfg.FeishuWebhookURL != "" {
		t.Fatalf("expected empty webhook, got %q", cfg.FeishuWebhookURL)
	}
}

import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { appStore } from '@/state/appStore';
import { gatewaySchema, pairingSchema } from '@/domain/validation';
import { BrandMark } from '@/components/ui/BrandMark';
import { CapsuleTabs } from '@/components/ui/CapsuleTabs';
import { IconActionButton } from '@/components/ui/IconActionButton';
import { useToast } from '@/components/ui/ToastViewport';

type Mode = 'key' | 'pairing';

export function ConnectScreen() {
  const { showToast } = useToast();
  const [mode, setMode] = useState<Mode>('key');
  const [serverUrl, setServerUrl] = useState(() => window.location.origin);
  const [token, setToken] = useState('');
  const [reveal, setReveal] = useState(false);
  const [code, setCode] = useState('');
  const [deviceName, setDeviceName] = useState(() => defaultDeviceName());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const parsed = mode === 'key'
      ? gatewaySchema.safeParse({ serverUrl, token })
      : pairingSchema.safeParse({ code, name: deviceName });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      parsed.error.issues.forEach((i) => { next[String(i.path[0])] = i.message; });
      setErrors(next);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      if (mode === 'key') await appStore.connectWithKey(serverUrl, token);
      else await appStore.connectWithPairingCode(serverUrl, code, deviceName);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '连接失败', 'danger');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="connect-screen safe-top safe-bottom">
      <div className="connect-card">
        <div className="connect-head">
          <span className="brand-badge lg" aria-hidden="true"><BrandMark size={20} /></span>
          <span className="connect-title">Dinglin</span>
        </div>
        <CapsuleTabs<Mode>
          ariaLabel="连接方式"
          stretch
          value={mode}
          onChange={(v) => { setMode(v); setErrors({}); }}
          options={[{ value: 'key', label: '密钥连接' }, { value: 'pairing', label: '配对码绑定' }]}
        />
        <form className="connect-form" onSubmit={submit} noValidate>
          <div className="field">
            <label className="field-label" htmlFor="gateway-url">网关地址</label>
            <input
              id="gateway-url"
              className="input"
              aria-label="网关地址"
              value={serverUrl}
              onChange={(e) => setServerUrl(e.target.value)}
              aria-invalid={Boolean(errors.serverUrl)}
              autoComplete="url"
            />
            {errors.serverUrl && <span className="field-error">{errors.serverUrl}</span>}
          </div>

          {mode === 'key' ? (
            <div className="field">
              <label className="field-label" htmlFor="gateway-token">主密钥或设备令牌</label>
              <div className="row gap-1" style={{ position: 'relative' }}>
                <input
                  id="gateway-token"
                  className="input"
                  aria-label="主密钥或设备令牌"
                  type={reveal ? 'text' : 'password'}
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  aria-invalid={Boolean(errors.token)}
                  autoComplete="off"
                  style={{ paddingRight: 44 }}
                />
                <div style={{ position: 'absolute', right: 0 }}>
                  <IconActionButton ariaLabel={reveal ? '隐藏密钥' : '显示密钥'} onClick={() => setReveal((v) => !v)}>
                    {reveal ? <EyeOff size={16} strokeWidth={1.75} /> : <Eye size={16} strokeWidth={1.75} />}
                  </IconActionButton>
                </div>
              </div>
              {errors.token && <span className="field-error">{errors.token}</span>}
            </div>
          ) : (
            <>
              <div className="field">
                <label className="field-label" htmlFor="pair-code">6 位配对码</label>
                <input
                  id="pair-code"
                  className="input pair-code-input"
                  aria-label="6 位配对码"
                  inputMode="numeric"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  aria-invalid={Boolean(errors.code)}
                />
                {errors.code && <span className="field-error">{errors.code}</span>}
              </div>
              <div className="field">
                <label className="field-label" htmlFor="device-name">设备名称</label>
                <input
                  id="device-name"
                  className="input"
                  aria-label="设备名称"
                  value={deviceName}
                  onChange={(e) => setDeviceName(e.target.value)}
                  aria-invalid={Boolean(errors.name)}
                />
                {errors.name && <span className="field-error">{errors.name}</span>}
              </div>
            </>
          )}

          <button type="submit" className="btn btn-solid btn-lg" disabled={busy} aria-label={mode === 'key' ? '连接' : '绑定并连接'}>
            {busy && <span className="spinner" aria-hidden="true" />}
            {mode === 'key' ? '连接' : '绑定并连接'}
          </button>
        </form>
      </div>
    </div>
  );
}

function defaultDeviceName(): string {
  const browser = /Edg/i.test(navigator.userAgent) ? 'Edge' : /Firefox/i.test(navigator.userAgent) ? 'Firefox' : /Chrome/i.test(navigator.userAgent) ? 'Chrome' : 'Browser';
  return `${browser} on Linux`;
}

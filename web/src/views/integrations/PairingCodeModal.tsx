import { useCallback, useEffect, useState } from 'react';
import { Dialog } from 'radix-ui';
import { Check, Copy, RefreshCw, X } from 'lucide-react';
import type { PairingCodeResult } from '@/domain/models';
import { appStore } from '@/state/appStore';
import { useToast } from '@/components/ui/ToastViewport';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function PairingCodeModal({ open, onOpenChange }: Props) {
  const { showToast } = useToast();
  const [code, setCode] = useState<PairingCodeResult | null>(null);
  const [now, setNow] = useState(Date.now());
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  const generate = useCallback(async () => {
    setBusy(true);
    try { setCode(await appStore.createPairingCode()); }
    catch (err) { showToast(err instanceof Error ? err.message : '生成失败', 'danger'); }
    finally { setBusy(false); }
  }, [showToast]);

  useEffect(() => {
    if (open && !code) void generate();
    if (!open) setCode(null);
  }, [open, code, generate]);

  useEffect(() => {
    if (!open || !code) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [open, code]);

  const remaining = code ? Math.max(0, Math.ceil((new Date(code.expires_at).getTime() - now) / 1000)) : 0;

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="modal-overlay" />
        <Dialog.Content className="modal-card" style={{ maxWidth: '400px' }} aria-describedby={undefined}>
          <div className="modal-head">
            <Dialog.Title className="modal-title" style={{ fontSize: 'var(--ui-font-size-lg)' }}>配对码</Dialog.Title>
            <Dialog.Close asChild><button type="button" className="icon-action" aria-label="关闭"><X size={16} strokeWidth={1.75} /></button></Dialog.Close>
          </div>
          <div className="pairing-display mono tabular-nums" aria-label="配对码">
            {code ? `${code.code.slice(0, 3)} ${code.code.slice(3)}` : '··· ···'}
          </div>
          <div className="row gap-2 secondary" style={{ fontSize: 'var(--ui-font-size-xs)' }}>
            <span className="tabular-nums">{remaining > 0 ? `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')} 后失效` : '已过期'}</span>
            <div className="grow" />
            {code && remaining > 0 && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={async () => {
                try { await navigator.clipboard.writeText(code.code); setCopied(true); window.setTimeout(() => setCopied(false), 1500); }
                catch { /* ignore */ }
              }}>
                {copied ? <Check size={14} strokeWidth={1.75} /> : <Copy size={14} strokeWidth={1.75} />}
                {copied ? '已复制' : '复制'}
              </button>
            )}
          </div>
          <div className="modal-actions">
            {remaining === 0 && (
              <button type="button" className="btn btn-solid" disabled={busy} onClick={() => void generate()}>
                {busy && <span className="spinner" aria-hidden="true" />}<RefreshCw size={14} strokeWidth={1.75} />重新生成
              </button>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

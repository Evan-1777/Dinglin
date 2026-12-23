import { useCallback, useEffect, useRef, useState } from 'react';
import { Dialog } from 'radix-ui';
import { Check, Copy, RefreshCw, X } from 'lucide-react';
import type { PairingCodeResult } from '@/domain/models';
import { appStore } from '@/state/appStore';
import { copyText } from '@/services/webPlatform';
import { useToast } from '@/components/ui/ToastViewport';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function PairingCodeModal({ open, onOpenChange }: Props) {
  const { showToast } = useToast();
  const [code, setCode] = useState<PairingCodeResult | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const reqSeqRef = useRef(0);

  const generate = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    setBusy(true);
    setFailed(false);
    setCopied(false);
    try {
      const result = await appStore.createPairingCode();
      if (seq !== reqSeqRef.current) return;
      setNow(Date.now());
      setCode(result);
    } catch (err) {
      if (seq !== reqSeqRef.current) return;
      setFailed(true);
      showToast(err instanceof Error ? err.message : '生成失败', 'danger');
    } finally {
      if (seq === reqSeqRef.current) setBusy(false);
    }
  }, [showToast]);

  useEffect(() => {
    const seqRef = reqSeqRef;
    if (open) {
      void generate();
      return () => { seqRef.current++; };
    }
    seqRef.current++;
    setCode(null);
    setCopied(false);
    setFailed(false);
    setBusy(false);
  }, [open, generate]);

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
            <span className="tabular-nums">
              {busy && !code ? '生成中…' : failed && !code ? '生成失败' : remaining > 0 ? `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')} 后失效` : '已过期'}
            </span>
            <div className="grow" />
            {code && remaining > 0 && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={async () => {
                const ok = await copyText(code.code);
                if (ok) { setCopied(true); window.setTimeout(() => setCopied(false), 1500); }
                else showToast('复制失败，请手动输入配对码', 'danger');
              }}>
                {copied ? <Check size={14} strokeWidth={1.75} /> : <Copy size={14} strokeWidth={1.75} />}
                {copied ? '已复制' : '复制'}
              </button>
            )}
          </div>
          <div className="modal-actions">
            {(!busy || code) && (
              <button type="button" className={`btn ${code && remaining === 0 || failed ? 'btn-solid' : 'btn-soft'}`} disabled={busy} onClick={() => void generate()}>
                {busy && <span className="spinner" aria-hidden="true" />}<RefreshCw size={14} strokeWidth={1.75} />重新生成
              </button>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

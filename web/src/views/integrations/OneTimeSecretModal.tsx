import { useState } from 'react';
import { Dialog } from 'radix-ui';
import { Check, Copy, X } from 'lucide-react';
import { copyText } from '@/services/webPlatform';
import { useToast } from '@/components/ui/ToastViewport';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  token: string;
  callbackSecret?: string;
}

export function OneTimeSecretModal({ open, onOpenChange, title, token, callbackSecret }: Props) {
  const { showToast } = useToast();
  const [copied, setCopied] = useState('');
  const copy = async (key: string, value: string) => {
    const ok = await copyText(value);
    if (ok) {
      setCopied(key);
      window.setTimeout(() => setCopied((cur) => (cur === key ? '' : cur)), 1600);
    } else {
      showToast('复制失败，请手动选择复制', 'danger');
    }
  };
  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!next) setCopied(''); onOpenChange(next); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="modal-overlay" />
        <Dialog.Content
          className="modal-card"
          style={{ maxWidth: '480px' }}
          aria-describedby={undefined}
          onInteractOutside={(e) => e.preventDefault()}
        >
          <div className="modal-head">
            <Dialog.Title className="modal-title" style={{ fontSize: 'var(--ui-font-size-lg)' }}>{title}</Dialog.Title>
            <Dialog.Close asChild><button type="button" className="icon-action" aria-label="关闭"><X size={16} strokeWidth={1.75} /></button></Dialog.Close>
          </div>
          <div className="field">
            <span className="field-label">访问令牌 · 仅显示一次</span>
            <div className="row gap-2" style={{ alignItems: 'flex-start' }}>
              <code className="secret-box mono grow">{token}</code>
              <button type="button" className="icon-action" aria-label="复制访问令牌" onClick={() => void copy('token', token)}>
                {copied === 'token' ? <Check size={16} strokeWidth={1.75} /> : <Copy size={16} strokeWidth={1.75} />}
              </button>
            </div>
          </div>
          {callbackSecret && (
            <div className="field">
              <span className="field-label">回调签名密钥 · 仅显示一次</span>
              <div className="row gap-2" style={{ alignItems: 'flex-start' }}>
                <code className="secret-box mono grow">{callbackSecret}</code>
                <button type="button" className="icon-action" aria-label="复制回调签名密钥" onClick={() => void copy('secret', callbackSecret)}>
                  {copied === 'secret' ? <Check size={16} strokeWidth={1.75} /> : <Copy size={16} strokeWidth={1.75} />}
                </button>
              </div>
            </div>
          )}
          <div className="modal-actions">
            <Dialog.Close asChild><button type="button" className="btn btn-solid">完成</button></Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

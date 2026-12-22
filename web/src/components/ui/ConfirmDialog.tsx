import type { ReactNode } from 'react';
import { AlertDialog } from 'radix-ui';
import { X } from 'lucide-react';

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
  danger?: boolean;
  trigger?: ReactNode;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  onConfirm,
  danger = true,
  trigger,
}: ConfirmDialogProps) {
  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      {trigger && <AlertDialog.Trigger asChild>{trigger}</AlertDialog.Trigger>}
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="modal-overlay" />
        <AlertDialog.Content className="modal-card" style={{ maxWidth: '400px' }}>
          <div className="modal-head">
            <AlertDialog.Title className="modal-title" style={{ fontSize: 'var(--ui-font-size-lg)' }}>{title}</AlertDialog.Title>
            <AlertDialog.Cancel asChild>
              <button type="button" className="icon-action" aria-label="关闭"><X size={16} strokeWidth={1.75} /></button>
            </AlertDialog.Cancel>
          </div>
          <AlertDialog.Description className="modal-desc">{description}</AlertDialog.Description>
          <div className="modal-actions">
            <AlertDialog.Cancel asChild>
              <button type="button" className="btn btn-soft">取消</button>
            </AlertDialog.Cancel>
            <AlertDialog.Action asChild>
              <button
                type="button"
                className={`btn ${danger ? 'btn-danger' : 'btn-solid'}`}
                onClick={onConfirm}
              >
                {confirmLabel}
              </button>
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

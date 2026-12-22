import { Check, CheckCheck, Trash2, X } from 'lucide-react';

interface BulkActionBarProps {
  count: number;
  total: number;
  onSelectAll: () => void;
  onClearAll: () => void;
  onMarkRead: () => void;
  onMarkUnread: () => void;
  onDelete: () => void;
  onExit: () => void;
}

export function BulkActionBar({
  count, total, onSelectAll, onClearAll, onMarkRead, onMarkUnread, onDelete, onExit,
}: BulkActionBarProps) {
  return (
    <div className="bulk-bar glass-surface" role="toolbar" aria-label="批量操作">
      <span className="bulk-count tabular-nums">{count} 项已选</span>
      <button type="button" className="btn btn-ghost btn-sm" onClick={count === total ? onClearAll : onSelectAll}>
        {count === total ? '取消全选' : '全选'}
      </button>
      <div className="grow" />
      <button type="button" className="btn btn-ghost btn-sm" onClick={onMarkRead}><Check size={14} strokeWidth={1.75} />标为已读</button>
      <button type="button" className="btn btn-ghost btn-sm" onClick={onMarkUnread}><CheckCheck size={14} strokeWidth={1.75} />标为未读</button>
      <button type="button" className="btn btn-ghost btn-sm" style={{ color: 'var(--ui-status-danger-fg)' }} onClick={onDelete}>
        <Trash2 size={14} strokeWidth={1.75} />删除
      </button>
      <IconExit onClick={onExit} />
    </div>
  );
}

function IconExit({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="icon-action" aria-label="退出多选" onClick={onClick}>
      <X size={16} strokeWidth={1.75} />
    </button>
  );
}

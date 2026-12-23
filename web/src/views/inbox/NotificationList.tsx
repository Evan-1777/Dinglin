import { Check, SearchX, Trash2 } from 'lucide-react';
import type { DinglinNotification, DinglinSource } from '@/domain/models';
import { formatRelative } from '@/domain/time';
import { IconActionButton } from '@/components/ui/IconActionButton';
import { EmptyState, ErrorState, SkeletonList } from '@/components/ui/StateViews';

interface NotificationListProps {
  items: DinglinNotification[];
  sources: DinglinSource[];
  selectedId: string | null;
  multi: boolean;
  selectedIds: Set<string>;
  loading: boolean;
  error: string | null;
  filtered: boolean;
  onRetry: () => void;
  onResetFilter: () => void;
  onCreate: () => void;
  onSelect: (id: string) => void;
  onToggleRead: (id: string, read: boolean) => void;
  onDelete: (id: string) => void;
  onToggleMultiId: (id: string) => void;
}

const ROW_STATUS_LABEL: Partial<Record<DinglinNotification['status'], string>> = {
  acked: '已确认',
  snoozed: '已延后',
  dismissed: '已忽略',
};

export function NotificationList({
  items, sources, selectedId, multi, selectedIds, loading, error, filtered,
  onRetry, onResetFilter, onCreate, onSelect, onToggleRead, onDelete, onToggleMultiId,
}: NotificationListProps) {
  if (loading) return <SkeletonList rows={5} />;
  if (error) return <ErrorState title="读取通知失败" onRetry={onRetry} />;
  if (!items.length) {
    return filtered
      ? (
        <EmptyState
          icon={<SearchX size={20} strokeWidth={1.65} />}
          title="无匹配通知"
          action={<button type="button" className="btn btn-soft" onClick={onResetFilter}>重置筛选</button>}
        />
      )
      : (
        <EmptyState
          title="暂无通知"
          action={<button type="button" className="btn btn-soft" onClick={onCreate}>查看来源与设备</button>}
        />
      );
  }

  const sourceById = new Map(sources.map((s) => [s.id, s]));

  return (
    <ul className="notification-list" aria-label="通知列表">
      {items.map((n) => {
        const src = n.source_id ? sourceById.get(n.source_id) : undefined;
        const unread = n.status === 'unread';
        const critical = n.priority === 'critical';
        const statusLabel = ROW_STATUS_LABEL[n.status];
        return (
          <li key={n.id}>
            <article
              className={`notification-row ${selectedId === n.id ? 'selected' : ''} ${unread ? 'unread' : 'read'} ${critical ? 'critical' : ''}`}
              data-testid="notification-row"
              data-notification-id={n.id}
              onClick={() => multi ? onToggleMultiId(n.id) : onSelect(n.id)}
            >
              {multi && (
                <input
                  type="checkbox"
                  className="checkbox"
                  aria-label={`选择 ${n.title}`}
                  checked={selectedIds.has(n.id)}
                  onChange={() => onToggleMultiId(n.id)}
                  onClick={(e) => e.stopPropagation()}
                />
              )}
              <div className="notification-row-main">
                <div className="notification-row-head">
                  <span className="notification-row-title truncate">{n.title}</span>
                  <span className="notification-row-time tabular-nums">{formatRelative(n.created_at)}</span>
                </div>
                <div className="notification-row-sub">{n.body || src?.name || '—'}</div>
                <div className="notification-row-meta">
                  <span className="row gap-2 truncate">
                    {src && (
                      <span className="row gap-1 truncate">
                        <span className="sidebar-source-dot" style={{ background: src.color, width: 6, height: 6 }} aria-hidden="true" />
                        <span className="truncate">{src.name}</span>
                      </span>
                    )}
                    {critical && <span className="detail-tag priority-critical">紧急</span>}
                    {statusLabel && <span className={`detail-tag status-${n.status}`}>{statusLabel}</span>}
                  </span>
                </div>
              </div>
              {!multi && (
                <div className="notification-row-actions" onClick={(e) => e.stopPropagation()}>
                  <IconActionButton
                    ariaLabel={unread ? '标为已读' : '标为未读'}
                    onClick={() => onToggleRead(n.id, !unread)}
                  >
                    <Check size={14} strokeWidth={1.75} />
                  </IconActionButton>
                  <IconActionButton ariaLabel="删除通知" className="danger" onClick={() => onDelete(n.id)}>
                    <Trash2 size={14} strokeWidth={1.75} />
                  </IconActionButton>
                </div>
              )}
            </article>
          </li>
        );
      })}
    </ul>
  );
}

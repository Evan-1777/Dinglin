import { useEffect, useState } from 'react';
import { ArrowLeft, BellOff, Check, ChevronDown, Clock3, Inbox, Trash2, X } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import type { DinglinNotification, DinglinReceipt, DinglinSettings, DinglinSource } from '@/domain/models';
import { formatAbsolute, formatRelative, minutesUntilTomorrowMorning } from '@/domain/time';
import { IconActionButton } from '@/components/ui/IconActionButton';
import { useToast } from '@/components/ui/ToastViewport';
import { appStore } from '@/state/appStore';

interface NotificationDetailProps {
  notification: DinglinNotification | null;
  source?: DinglinSource;
  settings: DinglinSettings;
  receipts: DinglinReceipt[];
  unreadCount: number;
  drillDown: boolean;
  onBack: () => void;
  onToggleRead: (id: string, read: boolean) => void;
  onDelete: (id: string) => void;
}

const STATUS_LABEL: Record<string, string> = {
  unread: '未读', read: '已读', acked: '已确认', snoozed: '已延后', dismissed: '已忽略',
};

export function NotificationDetail({
  notification, source, settings, receipts, unreadCount, drillDown, onBack, onToggleRead, onDelete,
}: NotificationDetailProps) {
  const { showToast } = useToast();
  const [snoozeMenu, setSnoozeMenu] = useState(false);

  const notificationId = notification?.id;
  useEffect(() => {
    if (notificationId) void appStore.loadReceipts(notificationId).catch(() => {});
  }, [notificationId]);

  if (!notification) {
    return (
      <div className="detail-placeholder">
        <div className="detail-placeholder-emblem" aria-hidden="true">
          <Inbox size={24} strokeWidth={1.6} />
        </div>
        <div className="detail-placeholder-count tabular-nums">{unreadCount}</div>
        <div className="detail-placeholder-label">未读通知</div>
        <div className="detail-placeholder-keys" aria-hidden="true">
          <kbd>J</kbd><kbd>K</kbd><kbd>E</kbd><kbd>/</kbd>
        </div>
      </div>
    );
  }

  const unread = notification.status === 'unread';

  const submitSnooze = async (minutes: number) => {
    setSnoozeMenu(false);
    try {
      await appStore.submitReceipt(notification.id, 'snooze', minutes);
      showToast(`延后 ${minutes} 分钟`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '延后失败', 'danger');
    }
  };

  const runQuickAction = async (action: { id: string; label: string; payload?: Record<string, unknown> }) => {
    try {
      await appStore.submitReceipt(notification.id, action.id, undefined, action.payload);
      showToast('回执已提交', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '提交失败', 'danger');
    }
  };

  return (
    <article className={`notification-detail ${drillDown ? 'drill-down' : ''}`} data-testid="notification-detail">
      <div className="detail-toolbar">
        {drillDown && (
          <button type="button" className="btn btn-ghost btn-sm detail-back-btn" aria-label="返回列表" onClick={onBack}>
            <ArrowLeft size={15} strokeWidth={1.75} />返回
          </button>
        )}
        <div className="grow" />
        <IconActionButton ariaLabel={unread ? '标为已读' : '标为未读'} onClick={() => onToggleRead(notification.id, !unread)}>
          <Check size={16} strokeWidth={1.75} />
        </IconActionButton>
        <DropdownMenu.Root open={snoozeMenu} onOpenChange={setSnoozeMenu}>
          <DropdownMenu.Trigger asChild>
            <IconActionButton ariaLabel="延后通知" active={snoozeMenu}>
              <Clock3 size={16} strokeWidth={1.75} />
            </IconActionButton>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content className="menu-content glass-surface" align="end" sideOffset={6}>
              <DropdownMenu.Item className="menu-item" onSelect={() => void submitSnooze(settings.default_snooze_minutes)}>
                默认 {settings.default_snooze_minutes} 分钟
              </DropdownMenu.Item>
              {[15, 30, 60].map((m) => (
                <DropdownMenu.Item key={m} className="menu-item" onSelect={() => void submitSnooze(m)}>{m} 分钟</DropdownMenu.Item>
              ))}
              <DropdownMenu.Item className="menu-item" onSelect={() => void submitSnooze(minutesUntilTomorrowMorning())}>
                明天早上
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
        <IconActionButton ariaLabel="删除通知" className="danger" onClick={() => onDelete(notification.id)}>
          <Trash2 size={16} strokeWidth={1.75} />
        </IconActionButton>
        <IconActionButton ariaLabel="关闭详情" className="desktop-only" onClick={onBack}>
          <X size={15} strokeWidth={1.75} />
        </IconActionButton>
      </div>

      <div className="detail-scroll">
        <div className="detail-body">
          <div className="detail-header">
            <div className="detail-meta row gap-2">
              {source && (
                <span className="detail-source-pill">
                  <span className="sidebar-source-dot" style={{ background: source.color, width: 7, height: 7 }} aria-hidden="true" />
                  {source.name}
                </span>
              )}
              <span className="muted mono tabular-nums" title={formatAbsolute(notification.created_at)}>{formatAbsolute(notification.created_at)}</span>
              <span className="muted">{formatRelative(notification.created_at)}</span>
              {notification.priority === 'critical' && <span className="detail-tag priority-critical">紧急</span>}
              <span className={`detail-tag status-${notification.status}`}>{STATUS_LABEL[notification.status] ?? notification.status}</span>
              {notification.category && <span className="detail-tag">{notification.category}</span>}
            </div>
            <h2 className="detail-title">{notification.title}</h2>
          </div>

          <p className="detail-text">{notification.body}</p>

          {notification.snoozed_until && (
            <div className="detail-snoozed">
              <BellOff size={14} strokeWidth={1.75} />延后至 {formatAbsolute(notification.snoozed_until)}
            </div>
          )}

          {notification.actions && notification.actions.length > 0 && (
            <div className="detail-actions">
              {notification.actions.map((a, idx) => (
                <button
                  key={a.id}
                  type="button"
                  className={`btn ${idx === 0 ? 'btn-solid' : 'btn-outline'}`}
                  onClick={() => void runQuickAction(a)}
                >
                  {a.label}
                </button>
              ))}
            </div>
          )}

          {notification.metadata && Object.keys(notification.metadata).length > 0 && (
            <details className="detail-metadata">
              <summary>元数据 <ChevronDown size={14} strokeWidth={1.75} /></summary>
              <dl>
                {Object.entries(notification.metadata).map(([k, v]) => (
                  <div key={k}><dt>{k}</dt><dd className="mono">{typeof v === 'string' ? v : JSON.stringify(v)}</dd></div>
                ))}
              </dl>
            </details>
          )}

          {receipts.length > 0 && (
            <div className="detail-receipts">
              <div className="section-title">回执记录</div>
              <ul>
                {receipts.map((r) => (
                  <li key={r.id}>
                    <span className="receipt-dot" aria-hidden="true" />
                    <span>{r.action_label || r.action_id}</span>
                    <span className="muted mono tabular-nums">{formatAbsolute(r.created_at)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

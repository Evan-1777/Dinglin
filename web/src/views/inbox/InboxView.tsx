import { IconButton } from '@radix-ui/themes';
import { useMemo, useRef, useState } from 'react';
import { DropdownMenu } from 'radix-ui';
import { ListChecks, MoreHorizontal, Search, X } from 'lucide-react';
import { appStore, useAppStore } from '@/state/appStore';
import { useToast } from '@/components/ui/ToastViewport';
import { CapsuleTabs } from '@/components/ui/CapsuleTabs';
import { IconActionButton } from '@/components/ui/IconActionButton';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { NotificationList } from '@/views/inbox/NotificationList';
import { NotificationDetail } from '@/views/inbox/NotificationDetail';
import { BulkActionBar } from '@/views/inbox/BulkActionBar';
import { useInboxKeyboard } from '@/views/inbox/useInboxKeyboard';

type Filter = 'all' | 'unread' | 'critical';

export function InboxView() {
  const state = useAppStore();
  const { showToast } = useToast();
  const [filter, setFilter] = useState<Filter>('all');
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [multi, setMulti] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmAction, setConfirmAction] = useState<null | { kind: 'single' | 'bulk' | 'clear'; id?: string }>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const items = useMemo(() => state.notifications.filter((n) => {
    if (state.selectedSourceId && n.source_id !== state.selectedSourceId) return false;
    if (filter === 'unread' && n.status !== 'unread') return false;
    if (filter === 'critical' && n.priority !== 'critical') return false;
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      if (!n.title.toLowerCase().includes(q) && !n.body.toLowerCase().includes(q)) return false;
    }
    return true;
  }), [state.notifications, state.selectedSourceId, filter, query]);

  const selected = state.notifications.find((n) => n.id === state.selectedNotificationId) ?? null;
  const sourceById = useMemo(() => new Map(state.sources.map((s) => [s.id, s])), [state.sources]);
  const activeSource = state.selectedSourceId ? sourceById.get(state.selectedSourceId) : undefined;
  const filtered = filter !== 'all' || Boolean(query.trim()) || Boolean(state.selectedSourceId);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); if (ok) showToast(ok, 'success'); }
    catch (err) { showToast(err instanceof Error ? err.message : '操作失败', 'danger'); }
  };

  const selectItem = (id: string) => {
    appStore.setSelectedNotification(id);
    const item = state.notifications.find((n) => n.id === id);
    if (item?.status === 'unread') void run(() => appStore.markNotificationRead(id, true), '');
  };

  const toggleMultiId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const exitMulti = () => { setMulti(false); setSelectedIds(new Set()); };

  useInboxKeyboard({
    enabled: state.view === 'inbox' && !multi,
    onNext: () => {
      const idx = items.findIndex((n) => n.id === state.selectedNotificationId);
      const next = items[Math.min(items.length - 1, idx + 1)];
      if (next) selectItem(next.id);
    },
    onPrev: () => {
      const idx = items.findIndex((n) => n.id === state.selectedNotificationId);
      const prev = items[Math.max(0, idx <= 0 ? 0 : idx - 1)];
      if (prev) selectItem(prev.id);
    },
    onToggleRead: () => {
      if (selected) void run(() => appStore.markNotificationRead(selected.id, selected.status === 'unread'), '');
    },
    onDelete: () => { if (selected) setConfirmAction({ kind: 'single', id: selected.id }); },
    onSearch: () => { setSearchOpen(true); window.setTimeout(() => searchRef.current?.focus(), 0); },
    onEscape: () => {
      if (multi) exitMulti();
      else appStore.setSelectedNotification(null);
    },
  });

  const confirm = () => {
    const action = confirmAction;
    setConfirmAction(null);
    if (!action) return;
    if (action.kind === 'clear') void run(() => appStore.clearRead(), '已清空已读');
    if (action.kind === 'single' && action.id) void run(() => appStore.deleteNotification(action.id!), '已删除通知');
    if (action.kind === 'bulk') {
      const ids = [...selectedIds];
      void run(() => appStore.batchNotifications('delete', ids), `已删除 ${ids.length} 项`).then(exitMulti);
    }
  };

  return (
    <div className="inbox-view">
      <div className="view-toolbar">
        <div className="row gap-2" style={{ flexWrap: 'wrap' }}>
          <CapsuleTabs<Filter>
            ariaLabel="通知筛选"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: '全部', count: state.notifications.filter((n) => !state.selectedSourceId || n.source_id === state.selectedSourceId).length },
              { value: 'unread', label: '未读', count: state.notifications.filter((n) => n.status === 'unread' && (!state.selectedSourceId || n.source_id === state.selectedSourceId)).length },
              { value: 'critical', label: '紧急' },
            ]}
          />
          {activeSource && (
            <button type="button" className="filter-chip" aria-label={`清除来源筛选 ${activeSource.name}`} onClick={() => appStore.setSelectedSource(null)}>
              <span className="status-dot" style={{ background: activeSource.color }} aria-hidden="true" />
              {activeSource.name}<X size={13} strokeWidth={1.75} />
            </button>
          )}
        </div>
        <div className="row gap-1">
          {searchOpen ? (
            <div className="row gap-1">
              <input
                ref={searchRef}
                className="input"
                aria-label="搜索通知"
                placeholder="搜索"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                style={{ width: 180 }}
              />
              <IconActionButton ariaLabel="关闭搜索" onClick={() => { setSearchOpen(false); setQuery(''); }}>
                <X size={15} strokeWidth={1.75} />
              </IconActionButton>
            </div>
          ) : (
            <IconActionButton ariaLabel="搜索通知" onClick={() => { setSearchOpen(true); window.setTimeout(() => searchRef.current?.focus(), 0); }}>
              <Search size={16} strokeWidth={1.75} />
            </IconActionButton>
          )}
          <IconActionButton ariaLabel="多选模式" active={multi} onClick={() => { setMulti((v) => !v); setSelectedIds(new Set()); }}>
            <ListChecks size={16} strokeWidth={1.75} />
          </IconActionButton>
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <IconButton className="icon-action" variant="ghost" color="gray" aria-label="更多操作" title="更多操作"><MoreHorizontal size={16} strokeWidth={1.75} /></IconButton>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content className="menu-content glass-surface" align="end" sideOffset={6}>
                <DropdownMenu.Item className="menu-item" onSelect={() => void run(() => appStore.markAllRead(), '已全部标为已读')}>全部标为已读</DropdownMenu.Item>
                <DropdownMenu.Item className="menu-item danger" onSelect={() => setConfirmAction({ kind: 'clear' })}>清空已读</DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>
      </div>

      <div className={`inbox-split ${selected ? 'show-detail' : ''}`}>
        <div className="inbox-list-pane">
          <NotificationList
            items={items}
            sources={state.sources}
            selectedId={state.selectedNotificationId}
            multi={multi}
            selectedIds={selectedIds}
            loading={false}
            error={null}
            filtered={filtered}
            onRetry={() => void appStore.refreshAll()}
            onResetFilter={() => { setFilter('all'); setQuery(''); appStore.setSelectedSource(null); }}
            onCreate={() => appStore.setView('integrations')}
            onSelect={selectItem}
            onToggleRead={(id, read) => void run(() => appStore.markNotificationRead(id, read), '')}
            onDelete={(id) => setConfirmAction({ kind: 'single', id })}
            onToggleMultiId={toggleMultiId}
          />
        </div>
        <div className="inbox-detail-pane">
          <NotificationDetail
            notification={selected}
            source={selected?.source_id ? sourceById.get(selected.source_id) : undefined}
            settings={state.settings}
            receipts={selected ? state.receiptsByNotification[selected.id] ?? [] : []}
            unreadCount={state.notifications.filter((n) => n.status === 'unread').length}
            drillDown={Boolean(selected)}
            onBack={() => appStore.setSelectedNotification(null)}
            onToggleRead={(id, read) => void run(() => appStore.markNotificationRead(id, read), '')}
            onDelete={(id) => setConfirmAction({ kind: 'single', id })}
          />
        </div>
      </div>

      {multi && selectedIds.size > 0 && (
        <BulkActionBar
          count={selectedIds.size}
          total={items.length}
          onSelectAll={() => setSelectedIds(new Set(items.map((i) => i.id)))}
          onClearAll={() => setSelectedIds(new Set())}
          onMarkRead={() => void run(() => appStore.batchNotifications('read', [...selectedIds]), '已标为已读').then(() => setSelectedIds(new Set()))}
          onMarkUnread={() => void run(() => appStore.batchNotifications('unread', [...selectedIds]), '已标为未读').then(() => setSelectedIds(new Set()))}
          onDelete={() => setConfirmAction({ kind: 'bulk' })}
          onExit={exitMulti}
        />
      )}

      <ConfirmDialog
        open={confirmAction !== null}
        onOpenChange={(open) => { if (!open) setConfirmAction(null); }}
        title={confirmAction?.kind === 'clear' ? '清空已读通知' : confirmAction?.kind === 'bulk' ? `删除 ${selectedIds.size} 项通知` : '删除通知'}
        description={confirmAction?.kind === 'clear' ? `${activeSource ? '来源「' + activeSource.name + '」' : '全部来源'}的已读通知将被永久移除。搜索和列表筛选不影响清空范围。` : '所选通知将被永久移除，无法恢复。'}
        confirmLabel={confirmAction?.kind === 'clear' ? '清空已读' : confirmAction?.kind === 'bulk' ? '删除通知' : '删除通知'}
        onConfirm={confirm}
      />
    </div>
  );
}

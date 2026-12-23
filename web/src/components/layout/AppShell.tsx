import { useEffect, useState, type ReactNode } from 'react';
import { Clock, Inbox, Moon, PanelLeftClose, PanelLeftOpen, RefreshCw, Server, Settings, Sun } from 'lucide-react';
import { AppView } from '@/domain/models';
import { appStore, useAppStore } from '@/state/appStore';
import { useThemePreference } from '@/theme/ThemeProvider';
import { useToast } from '@/components/ui/ToastViewport';
import { IconActionButton } from '@/components/ui/IconActionButton';
import { BrandMark } from '@/components/ui/BrandMark';

const VIEW_TITLES: Record<AppView, string> = {
  inbox: '收件箱',
  schedules: '时间表',
  integrations: '来源与设备',
  settings: '偏好设置',
};

const NAV_ITEMS: { view: AppView; label: string; icon: typeof Inbox }[] = [
  { view: 'inbox', label: '收件箱', icon: Inbox },
  { view: 'schedules', label: '时间表', icon: Clock },
  { view: 'integrations', label: '来源与设备', icon: Server },
  { view: 'settings', label: '偏好设置', icon: Settings },
];

export function AppShell({ children }: { children: ReactNode }) {
  const state = useAppStore();
  const { appearance, setPreference } = useThemePreference();
  const { showToast } = useToast();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [isTablet, setIsTablet] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 600 && window.innerWidth < 1200 : false));
  const collapsed = (isTablet || state.sidebarCollapsed) && !drawerOpen;

  useEffect(() => {
    const onResize = () => {
      const tablet = window.innerWidth >= 600 && window.innerWidth < 1200;
      setIsTablet(tablet);
      if (!tablet) setDrawerOpen(false);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const unread = state.notifications.filter((n) => n.status === 'unread').length;
  const activeSchedules = state.schedules.filter((s) => s.enabled && s.state === 'active').length;
  const counts: Record<AppView, number> = { inbox: unread, schedules: activeSchedules, integrations: 0, settings: 0 };

  const go = (view: AppView) => {
    appStore.setView(view);
    setDrawerOpen(false);
  };

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setDrawerOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  return (
    <div className="app-root">
      {drawerOpen && (
        <button
          type="button"
          className="sidebar-backdrop"
          aria-label="关闭导航抽屉"
          onClick={() => setDrawerOpen(false)}
        />
      )}
      <aside className={`app-sidebar ${collapsed ? 'collapsed' : ''} ${drawerOpen ? 'drawer-open' : ''}`} aria-label="主导航栏">
        <div className="sidebar-top">
          <div className="brand-row">
            <button type="button" className="brand-button" aria-label="Dinglin 首页" onClick={() => { appStore.setSelectedSource(null); go('inbox'); }}>
              <span className="brand-badge" aria-hidden="true"><BrandMark size={16} /></span>
              {!collapsed && <span className="brand-title">Dinglin</span>}
            </button>
          </div>

          <nav className="nav-section" aria-label="视图切换">
            {NAV_ITEMS.map(({ view, label, icon: Icon }) => (
              <button
                key={view}
                type="button"
                className={`nav-item ${state.view === view && (view !== 'inbox' || !state.selectedSourceId) ? 'active' : ''}`}
                aria-label={label}
                aria-current={state.view === view ? 'page' : undefined}
                title={collapsed ? label : undefined}
                onClick={() => { if (view === 'inbox') appStore.setSelectedSource(null); go(view); }}
              >
                <span className="nav-item-left"><Icon size={16} strokeWidth={1.75} />{!collapsed && <span className="truncate">{label}</span>}</span>
                {!collapsed && counts[view] > 0 && <span className="nav-count tabular-nums">{counts[view]}</span>}
              </button>
            ))}
          </nav>

          {!collapsed && state.sources.filter((s) => s.enabled).length > 0 && (
            <div className="sidebar-sources" aria-label="来源快筛">
              <div className="sidebar-heading">来源</div>
              {state.sources.filter((s) => s.enabled).map((src) => {
                const srcUnread = state.notifications.filter((n) => n.source_id === src.id && n.status === 'unread').length;
                const active = state.view === 'inbox' && state.selectedSourceId === src.id;
                return (
                  <button
                    key={src.id}
                    type="button"
                    className={`nav-item ${active ? 'active' : ''}`}
                    aria-label={`筛选来源 ${src.name}`}
                    onClick={() => { appStore.setSelectedSource(active ? null : src.id); setDrawerOpen(false); }}
                  >
                    <span className="nav-item-left">
                      <span className="sidebar-source-dot" style={{ background: src.color }} aria-hidden="true" />
                      <span className="truncate">{src.name}</span>
                    </span>
                    {srcUnread > 0 && <span className="nav-count tabular-nums">{srcUnread}</span>}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="sidebar-footer">
          <div className="sidebar-footer-group">
            <IconActionButton
              ariaLabel={appearance === 'dark' ? '切换至浅色外观' : '切换至深色外观'}
              onClick={() => setPreference(appearance === 'dark' ? 'light' : 'dark')}
            >
              {appearance === 'dark' ? <Sun size={16} strokeWidth={1.75} /> : <Moon size={16} strokeWidth={1.75} />}
            </IconActionButton>
          </div>
          <IconActionButton
            ariaLabel={drawerOpen ? '收起导航栏' : collapsed ? '展开导航栏' : '收起导航栏'}
            onClick={() => {
              if (window.innerWidth < 1200) setDrawerOpen((v) => !v);
              else appStore.toggleSidebar();
            }}
          >
            {collapsed ? <PanelLeftOpen size={16} strokeWidth={1.75} /> : <PanelLeftClose size={16} strokeWidth={1.75} />}
          </IconActionButton>
        </div>
      </aside>

      <main className="app-main-sheet">
        <header className="app-topbar safe-top">
          <h1 className="app-topbar-title">{VIEW_TITLES[state.view]}</h1>
          <div className="app-topbar-meta">
            <span className={`conn-pill ${state.connectionStatus}`}>
              <span className={`status-dot ${state.connectionStatus}`} aria-hidden="true" />
              <span>{state.connectionStatus === 'connected' ? '已连接' : state.connectionStatus === 'disconnected' ? '未连接' : '重连中'}</span>
            </span>
            <IconActionButton
              ariaLabel="立即同步"
              disabled={syncing}
              onClick={() => {
                setSyncing(true);
                void appStore.syncNow()
                  .then(() => showToast('已同步', 'success'))
                  .catch(() => showToast('同步失败', 'danger'))
                  .finally(() => setSyncing(false));
              }}
            >
              <RefreshCw size={15} strokeWidth={1.75} className={syncing ? 'spin' : undefined} />
            </IconActionButton>
          </div>
        </header>
        <div className="app-content">{children}</div>
      </main>

      <nav className="mobile-nav safe-bottom" aria-label="移动端主导航">
        {NAV_ITEMS.map(({ view, label, icon: Icon }) => (
          <button
            key={view}
            type="button"
            className={`mobile-nav-item ${state.view === view ? 'active' : ''}`}
            aria-label={label}
            aria-current={state.view === view ? 'page' : undefined}
            onClick={() => go(view)}
          >
            <span className="mobile-nav-icon-wrap">
              <Icon size={20} strokeWidth={1.75} />
              {view === 'inbox' && unread > 0 && <span className="mobile-nav-badge" aria-hidden="true" />}
            </span>
            <span className="mobile-nav-label">{label === '来源与设备' ? '来源' : label === '偏好设置' ? '设置' : label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}

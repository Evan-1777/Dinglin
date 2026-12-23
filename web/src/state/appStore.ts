import { useSyncExternalStore } from 'react';
import type {
  AppView,
  ConnectionStatus,
  DinglinChannels,
  DinglinDevice,
  DinglinNotification,
  DinglinReceipt,
  DinglinSchedule,
  DinglinSettings,
  DinglinSource,
  NotificationStatus,
  SyncEvent,
} from '@/domain/models';
import { ApiClient, ApiError } from '@/services/apiClient';
import { SyncEngine, type SyncEventMeta } from '@/services/syncEngine';
import { AudioRinger, showDesktopNotification } from '@/services/webPlatform';

export const STORAGE_KEYS = {
  serverUrl: 'dinglin.server_url',
  authToken: 'dinglin.auth_token',
  deviceId: 'dinglin.device_id',
  lastSeq: 'dinglin.last_seq',
  themePref: 'dinglin.theme_pref',
  sidebarCollapsed: 'dinglin.sidebar_collapsed',
} as const;

const DEFAULT_SETTINGS: DinglinSettings = {
  dnd_enabled: false,
  dnd_start: '23:00',
  dnd_end: '07:00',
  default_snooze_minutes: 10,
  retention_days: 30,
};

export interface AppState {
  serverUrl: string;
  token: string;
  deviceId: string;
  connected: boolean;
  connectionStatus: ConnectionStatus;
  view: AppView;
  loading: boolean;
  error: string | null;
  notifications: DinglinNotification[];
  schedules: DinglinSchedule[];
  sources: DinglinSource[];
  devices: DinglinDevice[];
  settings: DinglinSettings;
  pendingSettings?: Partial<DinglinSettings>;
  savingSettings?: Partial<DinglinSettings>;
  settingsSaved?: boolean;
  channels: DinglinChannels;
  receiptsByNotification: Record<string, DinglinReceipt[]>;
  selectedNotificationId: string | null;
  selectedSourceId: string | null;
  ringingAlarm: DinglinSchedule | null;
  sidebarCollapsed: boolean;
  lastSeq: number;
}

export interface AppStoreOptions {
  api?: ApiClient;
  ringer?: AudioRinger;
  search?: string;
  replaceState?: (url: string) => void;
  realtime?: boolean;
}

function readStorage(key: string): string {
  try { return localStorage.getItem(key) ?? ''; } catch { return ''; }
}
function writeStorage(key: string, value: string) {
  try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key); } catch { /* ignore */ }
}

function sortNotifications(items: DinglinNotification[]) {
  return [...items].sort((a, b) => b.seq - a.seq);
}

export class AppStore {
  readonly api: ApiClient;
  private ringer: AudioRinger;
  private sync: SyncEngine | null = null;
  private listeners = new Set<() => void>();
  private state: AppState;
  private search: string;
  private replaceState: (url: string) => void;
  private realtimeEnabled: boolean;
  private settingsTimer?: number;
  private sessionSeq = 0;
  private settingsReqSeq = 0;
  private refreshReqSeq = 0;
  onNotice?: (message: string, tone?: 'info' | 'success' | 'danger') => void;

  constructor(options: AppStoreOptions = {}) {
    const serverUrl = readStorage(STORAGE_KEYS.serverUrl) || (typeof window !== 'undefined' ? window.location.origin : '');
    const token = readStorage(STORAGE_KEYS.authToken);
    const deviceId = readStorage(STORAGE_KEYS.deviceId);
    const lastSeq = Number(readStorage(STORAGE_KEYS.lastSeq)) || 0;
    this.api = options.api ?? new ApiClient(serverUrl, token);
    this.ringer = options.ringer ?? new AudioRinger();
    this.search = options.search ?? (typeof window !== 'undefined' ? window.location.search : '');
    this.replaceState = options.replaceState ?? ((url) => window.history.replaceState(null, '', url));
    this.realtimeEnabled = options.realtime ?? true;
    this.state = {
      serverUrl,
      token,
      deviceId,
      connected: false,
      connectionStatus: 'disconnected',
      view: 'inbox',
      loading: false,
      error: null,
      notifications: [],
      schedules: [],
      sources: [],
      devices: [],
      settings: { ...DEFAULT_SETTINGS },
      channels: { feishu_enabled: false },
      receiptsByNotification: {},
      selectedNotificationId: null,
      selectedSourceId: null,
      ringingAlarm: null,
      sidebarCollapsed: readStorage(STORAGE_KEYS.sidebarCollapsed) === '1',
      lastSeq,
    };
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getState = () => this.state;

  private setState(patch: Partial<Omit<AppState, 'ringingAlarm'>>) {
    if (patch.schedules) {
      const ringingAlarm = patch.schedules.find((s) => s.kind === 'alarm' && s.state === 'ringing') ?? null;
      if (ringingAlarm && !this.state.ringingAlarm) this.ringer.startLoop();
      if (!ringingAlarm && this.state.ringingAlarm) this.ringer.stopLoop();
      this.state = { ...this.state, ...patch, ringingAlarm };
    } else {
      this.state = { ...this.state, ...patch };
    }
    this.listeners.forEach((fn) => fn());
  }

  private persistCredentials(serverUrl: string, token: string, deviceId: string) {
    writeStorage(STORAGE_KEYS.serverUrl, serverUrl);
    writeStorage(STORAGE_KEYS.authToken, token);
    writeStorage(STORAGE_KEYS.deviceId, deviceId);
  }

  setView(view: AppView) {
    this.setState({ view });
  }

  setSelectedNotification(id: string | null) {
    this.setState({ selectedNotificationId: id });
  }

  setSelectedSource(id: string | null) {
    this.setState({ selectedSourceId: id, selectedNotificationId: null, view: id ? 'inbox' : this.state.view });
  }

  toggleSidebar() {
    const next = !this.state.sidebarCollapsed;
    writeStorage(STORAGE_KEYS.sidebarCollapsed, next ? '1' : '0');
    this.setState({ sidebarCollapsed: next });
  }

  setConnectionStatus(status: ConnectionStatus) {
    this.setState({ connectionStatus: status });
  }

  async connectWithKey(serverUrl: string, token: string, opts?: { realtime?: boolean }) {
    const session = ++this.sessionSeq;
    this.setState({ loading: true, error: null });
    this.api.updateCredentials(serverUrl, token);
    try {
      await this.api.healthz();
      if (session !== this.sessionSeq) return;
      this.persistCredentials(serverUrl, token, this.state.deviceId);
      this.setState({ serverUrl, token, connected: true, connectionStatus: 'connecting' });
      await this.refreshAll();
      if (session !== this.sessionSeq) return;
      await this.consumeDeepLink();
      if (session !== this.sessionSeq) return;
      if (opts?.realtime ?? this.realtimeEnabled) this.startSync();
      this.setState({ loading: false, error: null });
    } catch (err) {
      if (session === this.sessionSeq) this.setState({ loading: false, connected: false, connectionStatus: 'disconnected' });
      throw err;
    }
  }

  async connectWithPairingCode(serverUrl: string, code: string, name: string, opts?: { realtime?: boolean }) {
    const session = ++this.sessionSeq;
    this.setState({ loading: true, error: null });
    this.api.updateCredentials(serverUrl, '');
    try {
      const pair = await this.api.pairDevice({ code, name, platform: 'web', has_gms: false });
      if (session !== this.sessionSeq) return;
      const token = pair.device_token;
      this.persistCredentials(serverUrl, token, pair.device_id);
      this.setState({ serverUrl, token, deviceId: pair.device_id, connected: true, connectionStatus: 'connecting' });
      this.api.updateCredentials(serverUrl, token);
      await this.refreshAll();
      if (session !== this.sessionSeq) return;
      await this.consumeDeepLink();
      if (session !== this.sessionSeq) return;
      if (opts?.realtime ?? this.realtimeEnabled) this.startSync();
      this.setState({ loading: false, error: null });
    } catch (err) {
      if (session === this.sessionSeq) this.setState({ loading: false, connected: false, connectionStatus: 'disconnected' });
      throw err;
    }
  }

  async restoreSession() {
    if (!this.state.token || !this.state.serverUrl) return;
    await this.connectWithKey(this.state.serverUrl, this.state.token);
  }

  disconnect() {
    window.clearTimeout(this.settingsTimer);
    this.sessionSeq++;
    this.settingsReqSeq++;
    this.refreshReqSeq++;
    this.sync?.stop();
    this.sync = null;
    writeStorage(STORAGE_KEYS.authToken, '');
    writeStorage(STORAGE_KEYS.deviceId, '');
    this.setState({
      connected: false,
      connectionStatus: 'disconnected',
      token: '',
      deviceId: '',
      error: null,
      pendingSettings: undefined,
      savingSettings: undefined,
      settingsSaved: false,
      notifications: [],
      schedules: [],
      sources: [],
      devices: [],
      receiptsByNotification: {},
      selectedNotificationId: null,
      selectedSourceId: null,
      lastSeq: 0,
    });
    writeStorage(STORAGE_KEYS.lastSeq, '');
  }

  async refreshAll() {
    const session = this.sessionSeq;
    const reqSeq = ++this.refreshReqSeq;
    const settingsSeq = this.settingsReqSeq;
    const [notifications, schedules, sources, devices, snap] = await Promise.all([
      this.api.listNotifications({ limit: 200 }),
      this.api.listSchedules(),
      this.api.listSources(),
      this.api.listDevices(),
      this.api.getSettings(),
    ]);
    if (session !== this.sessionSeq || reqSeq !== this.refreshReqSeq) return;
    const prev = this.state.receiptsByNotification;
    const patch: Partial<Omit<AppState, 'ringingAlarm'>> = {
      notifications: sortNotifications(notifications),
      schedules,
      sources,
      devices,
      channels: snap.channels,
      error: null,
      receiptsByNotification: prev,
    };
    if (settingsSeq === this.settingsReqSeq && !this.state.savingSettings) {
      patch.settings = snap.settings;
    }
    this.setState(patch);
  }

  async syncNow() {
    if (this.sync) {
      const session = this.sessionSeq;
      const reqSeq = ++this.refreshReqSeq;
      const settingsSeq = this.settingsReqSeq;
      await this.sync.catchUp();
      const [sources, devices, snap] = await Promise.all([
        this.api.listSources(),
        this.api.listDevices(),
        this.api.getSettings(),
      ]);
      if (session !== this.sessionSeq || reqSeq !== this.refreshReqSeq) return;
      const patch: Partial<Omit<AppState, 'ringingAlarm'>> = {
        sources,
        devices,
        channels: snap.channels,
        error: null,
      };
      if (settingsSeq === this.settingsReqSeq && !this.state.savingSettings) {
        patch.settings = snap.settings;
      }
      this.setState(patch);
    } else {
      await this.refreshAll();
    }
  }

  startSync() {
    this.sync?.stop();
    this.sync = new SyncEngine(this.api, {
      onEvent: (ev, meta) => this.applySyncEvent(ev, meta),
      onStatus: (status) => this.setConnectionStatus(status),
    });
    this.sync.setLastSeq(this.state.lastSeq);
    void this.sync.start();
  }

  private advanceSeq(seq: number) {
    if (seq > this.state.lastSeq) {
      this.setState({ lastSeq: seq });
      writeStorage(STORAGE_KEYS.lastSeq, String(seq));
    }
  }

  async consumeDeepLink() {
    const params = new URLSearchParams(this.search);
    const notificationId = params.get('notification');
    const tab = params.get('tab');
    if (!notificationId && !tab) return;
    this.search = '';
    if (this.replaceState && typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('notification');
      url.searchParams.delete('tab');
      if (url.pathname === '/schedules' && tab === 'schedules') url.pathname = '/';
      this.replaceState(url.pathname + url.search + url.hash);
    }
    if (tab === 'schedules') this.setState({ view: 'schedules' });
    if (notificationId) {
      const session = this.sessionSeq;
      let target = this.state.notifications.find((n) => n.id === notificationId);
      if (!target) {
        try {
          target = await this.api.getNotification(notificationId);
          if (session !== this.sessionSeq || !this.state.connected) return;
          const exists = this.state.notifications.some((n) => n.id === target!.id);
          if (!exists) {
            this.setState({ notifications: sortNotifications([target, ...this.state.notifications]) });
          }
        } catch (err) {
          if (session !== this.sessionSeq || !this.state.connected) return;
          if (err instanceof ApiError && err.status === 404) {
            this.setState({ view: 'inbox', selectedNotificationId: null });
            this.onNotice?.('该通知不存在或已删除', 'danger');
            return;
          }
          this.setState({ view: 'inbox', selectedNotificationId: null });
          this.onNotice?.(err instanceof Error ? err.message : '加载通知失败', 'danger');
          return;
        }
      }
      this.setState({ view: 'inbox', selectedNotificationId: notificationId });
      if (target && target.status === 'unread') {
        try { await this.batchNotifications('read', [notificationId]); } catch { /* ignore */ }
      }
    }
  }

  applySyncEvent(raw: SyncEvent, meta?: SyncEventMeta) {
    this.advanceSeq(raw.seq);
    const replaying = Boolean(meta?.replaying);
    const p = (raw.payload && typeof raw.payload === 'object' ? raw.payload : {}) as Record<string, any>;
    switch (raw.event_type) {
      case 'notification.created': {
        const notif = (p.id ? p : raw.payload) as DinglinNotification;
        if (!notif?.id) return;
        const exists = this.state.notifications.some((n) => n.id === notif.id);
        // During replay after refreshAll, avoid downgrading an already-loaded record to its initial unread snapshot.
        if (replaying && exists) break;
        this.setState({
          notifications: exists
            ? this.state.notifications.map((n) => n.id === notif.id ? notif : n)
            : sortNotifications([notif, ...this.state.notifications]),
        });
        if (!replaying) {
          showDesktopNotification(notif.title, notif.body, notif.priority, this.state.settings);
        }
        break;
      }
      case 'notification.deleted': {
        const id = String(p.id ?? raw.entity_id);
        this.setState({
          notifications: this.state.notifications.filter((n) => n.id !== id),
          selectedNotificationId: this.state.selectedNotificationId === id ? null : this.state.selectedNotificationId,
        });
        break;
      }
      case 'notifications.read_all': {
        const sourceId = p.source_id ? String(p.source_id) : null;
        this.setState({
          notifications: this.state.notifications.map((n) => n.status === 'unread' && (!sourceId || n.source_id === sourceId) ? { ...n, status: 'read' } : n),
        });
        break;
      }
      case 'notifications.batch_updated': {
        const ids = new Set<string>(Array.isArray(p.ids) ? p.ids : []);
        const status = String(p.status ?? 'read') as NotificationStatus;
        this.setState({
          notifications: this.state.notifications.map((n) => ids.has(n.id) ? { ...n, status } : n),
        });
        break;
      }
      case 'notifications.batch_deleted': {
        const ids = new Set<string>(Array.isArray(p.ids) ? p.ids : []);
        this.setState({
          notifications: this.state.notifications.filter((n) => !ids.has(n.id)),
          selectedNotificationId: ids.has(this.state.selectedNotificationId ?? '') ? null : this.state.selectedNotificationId,
        });
        break;
      }
      case 'notifications.cleared_read': {
        const sourceId = p.source_id ? String(p.source_id) : null;
        this.removeNotifications((n) => n.status === 'read' && (!sourceId || n.source_id === sourceId));
        break;
      }
      case 'receipt.created': {
        const receipt = p.receipt as DinglinReceipt | undefined;
        const notif = p.notification as DinglinNotification | undefined;
        if (receipt) {
          const list = this.state.receiptsByNotification[receipt.notification_id] ?? [];
          const next = list.some((r) => r.id === receipt.id)
            ? list.map((r) => r.id === receipt.id ? receipt : r)
            : [...list, receipt];
          this.setState({ receiptsByNotification: { ...this.state.receiptsByNotification, [receipt.notification_id]: next } });
        }
        if (notif?.id && !replaying) {
          this.setState({
            notifications: this.state.notifications.map((n) => n.id === notif.id
              ? { ...n, status: notif.status, snoozed_until: notif.snoozed_until }
              : n),
          });
        }
        break;
      }
      case 'schedule.upsert': {
        const sc = (p.id ? p : raw.payload) as DinglinSchedule;
        if (!sc?.id) return;
        const existing = this.state.schedules.find((s) => s.id === sc.id);
        // Never downgrade a newer schedule snapshot during replay (avoids falsely ringing already-dismissed alarms).
        if (existing && (replaying || existing.version > sc.version) && existing.version >= sc.version) break;
        const schedules = existing
          ? this.state.schedules.map((s) => s.id === sc.id ? sc : s)
          : [...this.state.schedules, sc];
        this.setState({ schedules });
        break;
      }
      case 'schedule.delete': {
        const id = String(p.id ?? raw.entity_id);
        this.setState({ schedules: this.state.schedules.filter((s) => s.id !== id) });
        break;
      }
      case 'device.test':
        this.onNotice?.('测试推送已送达');
        break;
      default:
        break;
    }
  }

  private async optimisticStatus<T>(
    matches: (n: DinglinNotification) => boolean,
    status: NotificationStatus,
    action: () => Promise<T>,
  ): Promise<T> {
    const originals = new Map<DinglinNotification, DinglinNotification>();
    this.setState({
      notifications: this.state.notifications.map((n) => {
        if (!matches(n) || n.status === status) return n;
        const updated = { ...n, status };
        originals.set(updated, n);
        return updated;
      }),
    });
    try {
      return await action();
    } catch (err) {
      // A sync event or a later edit replaces the object and takes precedence.
      this.setState({ notifications: this.state.notifications.map((n) => originals.get(n) ?? n) });
      throw err;
    }
  }

  async markNotificationRead(id: string, read: boolean) {
    return this.batchNotifications(read ? 'read' : 'unread', [id]);
  }

  private removeNotifications(matches: (n: DinglinNotification) => boolean) {
    const notifications = this.state.notifications.filter((n) => !matches(n));
    const selected = this.state.selectedNotificationId;
    this.setState({
      notifications,
      selectedNotificationId: notifications.some((n) => n.id === selected) ? selected : null,
    });
  }

  async deleteNotification(id: string) {
    await this.api.deleteNotification(id);
    this.removeNotifications((n) => n.id === id);
  }

  async batchNotifications(action: 'read' | 'unread' | 'delete', ids: string[]) {
    const idSet = new Set(ids);
    const matches = (n: DinglinNotification) => idSet.has(n.id);
    if (action === 'delete') {
      const result = await this.api.batchNotifications(action, ids);
      this.removeNotifications(matches);
      return result;
    }
    return this.optimisticStatus(matches, action, () => this.api.batchNotifications(action, ids));
  }

  async markAllRead() {
    const sourceId = this.state.selectedSourceId ?? undefined;
    return this.optimisticStatus(
      (n) => n.status === 'unread' && (!sourceId || n.source_id === sourceId),
      'read',
      () => this.api.markAllRead(sourceId),
    );
  }

  async clearRead() {
    const sourceId = this.state.selectedSourceId ?? undefined;
    const targets = new Set(this.state.notifications.filter((n) =>
      n.status === 'read' && (!sourceId || n.source_id === sourceId)));
    const result = await this.api.clearRead(sourceId);
    this.removeNotifications((n) => targets.has(n));
    return result;
  }

  async submitReceipt(id: string, actionId: string, snoozeMinutes?: number, payload?: Record<string, unknown>) {
    const res = await this.api.submitReceipt(id, { action_id: actionId, snooze_minutes: snoozeMinutes, payload });
    const receipts = this.state.receiptsByNotification[id] ?? [];
    const next = receipts.some((r) => r.id === res.receipt.id)
      ? receipts.map((r) => r.id === res.receipt.id ? res.receipt : r)
      : [...receipts, res.receipt];
    this.setState({
      notifications: this.state.notifications.map((n) => n.id === id ? res.notification : n),
      receiptsByNotification: { ...this.state.receiptsByNotification, [id]: next },
    });
    return res;
  }

  async loadReceipts(id: string) {
    const receipts = await this.api.listReceipts(id);
    this.setState({ receiptsByNotification: { ...this.state.receiptsByNotification, [id]: receipts } });
    return receipts;
  }

  async createSchedule(body: Record<string, unknown>) {
    const sc = await this.api.createSchedule(body);
    this.setState({ schedules: [...this.state.schedules.filter((s) => s.id !== sc.id), sc] });
    return sc;
  }

  async updateSchedule(id: string, body: Record<string, unknown>) {
    const sc = await this.api.updateSchedule(id, body);
    this.setState({ schedules: this.state.schedules.map((s) => s.id === id ? sc : s) });
    return sc;
  }

  async deleteSchedule(id: string) {
    await this.api.deleteSchedule(id);
    this.setState({ schedules: this.state.schedules.filter((s) => s.id !== id) });
  }

  async toggleSchedule(id: string, enabled: boolean) {
    const sc = await this.api.toggleSchedule(id, enabled);
    this.setState({ schedules: this.state.schedules.map((s) => s.id === id ? sc : s) });
    return sc;
  }

  async snoozeSchedule(id: string, minutes?: number) {
    const sc = await this.api.snoozeSchedule(id, minutes);
    this.setState({ schedules: this.state.schedules.map((s) => s.id === id ? sc : s) });
    return sc;
  }

  async dismissSchedule(id: string) {
    const sc = await this.api.dismissSchedule(id);
    this.setState({ schedules: this.state.schedules.map((s) => s.id === id ? sc : s) });
    return sc;
  }

  async countdownAction(id: string, action: 'start' | 'resume' | 'pause' | 'reset') {
    const sc = await this.api.countdownAction(id, action);
    this.setState({ schedules: this.state.schedules.map((s) => s.id === id ? sc : s) });
    return sc;
  }

  async createSource(body: { name: string; slug: string; kind: string; color: string; callback_url: string }) {
    const res = await this.api.createSource(body);
    this.setState({ sources: [...this.state.sources, res.source] });
    return res;
  }

  async updateSource(id: string, body: Partial<{ name: string; color: string; callback_url: string; enabled: boolean }>) {
    const src = await this.api.updateSource(id, body);
    this.setState({ sources: this.state.sources.map((s) => s.id === id ? src : s) });
    return src;
  }

  async rotateSourceToken(id: string) {
    const res = await this.api.rotateSourceToken(id);
    this.setState({ sources: this.state.sources.map((s) => s.id === id ? { ...s, token_prefix: res.token_prefix } : s) });
    return res;
  }

  async deleteSource(id: string) {
    await this.api.deleteSource(id);
    this.setState({
      sources: this.state.sources.filter((s) => s.id !== id),
      selectedSourceId: this.state.selectedSourceId === id ? null : this.state.selectedSourceId,
    });
  }

  async createPairingCode() { return this.api.createPairingCode(); }

  async updateDevice(id: string, name: string) {
    const dev = await this.api.updateDevice(id, { name });
    this.setState({ devices: this.state.devices.map((d) => d.id === id ? dev : d) });
    return dev;
  }

  async deleteDevice(id: string) {
    await this.api.deleteDevice(id);
    this.setState({ devices: this.state.devices.filter((d) => d.id !== id) });
  }

  async testDevicePush(id: string) { return this.api.testDevicePush(id); }

  async testFeishu() { return this.api.testFeishu(); }

  editSettings(patch: Partial<DinglinSettings>) {
    this.setState({ pendingSettings: { ...this.state.pendingSettings, ...patch }, settingsSaved: false });
    this.scheduleSettingsSave();
  }

  private scheduleSettingsSave(delayMs = 500) {
    window.clearTimeout(this.settingsTimer);
    if (this.state.savingSettings) return;
    this.settingsTimer = window.setTimeout(() => void this.flushSettings(), delayMs);
  }

  private async flushSettings() {
    const { pendingSettings, settings } = this.state;
    if (!pendingSettings) return;
    const delta = { ...pendingSettings };
    for (const key of Object.keys(delta) as (keyof DinglinSettings)[]) {
      if (delta[key] === settings[key]) delete delta[key];
    }
    if (!Object.keys(delta).length) {
      this.setState({ pendingSettings: undefined });
      return;
    }
    this.setState({ pendingSettings: undefined, savingSettings: delta });
    let saved = false;
    try {
      await this.saveSettingsDelta(delta);
      saved = true;
    } catch (err) {
      if (this.state.savingSettings === delta) {
        this.onNotice?.(err instanceof Error ? err.message : '保存失败', 'danger');
      }
    }
    if (this.state.savingSettings !== delta) return;
    this.setState({ savingSettings: undefined, settingsSaved: saved && !this.state.pendingSettings });
    if (this.state.pendingSettings) this.scheduleSettingsSave(150);
    else if (saved) this.settingsTimer = window.setTimeout(() => this.setState({ settingsSaved: false }), 1800);
  }

  async saveSettingsDelta(patch: Partial<DinglinSettings>) {
    const session = this.sessionSeq;
    const reqSeq = ++this.settingsReqSeq;
    const settings = await this.api.updateSettings(patch);
    // Ignore stale out-of-order responses or responses from a previous session.
    if (session === this.sessionSeq && reqSeq === this.settingsReqSeq) {
      this.setState({ settings });
    }
    return settings;
  }

  dispose() {
    window.clearTimeout(this.settingsTimer);
    this.sessionSeq++;
    this.settingsReqSeq++;
    this.refreshReqSeq++;
    this.sync?.stop();
    this.ringer.stopLoop();
  }
}

export const appStore = new AppStore();

export function useAppStore<T = AppState>(selector?: (state: AppState) => T): T {
  return useSyncExternalStore(
    appStore.subscribe,
    () => (selector ? selector(appStore.getState()) : appStore.getState()) as T,
  ) as T;
}

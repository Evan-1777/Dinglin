import type {
  CreatedSourceResult,
  DinglinDevice,
  DinglinNotification,
  DinglinReceipt,
  DinglinSchedule,
  DinglinSettings,
  DinglinSource,
  PairDeviceResult,
  PairingCodeResult,
  SettingsSnapshot,
  SyncEvent,
} from '@/domain/models';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface SyncPage {
  events: SyncEvent[];
  latest_seq: number;
  has_more: boolean;
}

function normalizeBase(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export class ApiClient {
  private baseUrl: string;
  private token: string;

  constructor(baseUrl: string, token = '') {
    this.baseUrl = normalizeBase(baseUrl);
    this.token = token;
  }

  updateCredentials(baseUrl: string, token: string) {
    this.baseUrl = normalizeBase(baseUrl);
    this.token = token;
  }

  getBaseUrl() { return this.baseUrl; }
  getToken() { return this.token; }

  private async request<T>(
    method: string,
    path: string,
    options: { body?: unknown; auth?: boolean } = {},
  ): Promise<T> {
    const headers: Record<string, string> = {};
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    if (options.auth !== false && this.token) headers.Authorization = `Bearer ${this.token}`;
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      });
    } catch {
      throw new ApiError(0, 'network_error', '无法连接到网关');
    }
    const text = await res.text();
    let data: unknown = {};
    if (text) {
      try { data = JSON.parse(text); } catch { data = {}; }
    }
    if (res.status >= 400) {
      const err = (data as { error?: { code?: string; message?: string } })?.error;
      throw new ApiError(res.status, err?.code ?? 'request_failed', err?.message ?? `请求失败 (${res.status})`);
    }
    return data as T;
  }

  healthz() {
    return this.request<{ status: string; version: string }>('GET', '/healthz', { auth: false });
  }

  listNotifications(params: { q?: string; source_id?: string; priority?: string; status?: string; limit?: number } = {}) {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== '') query.set(k, String(v)); });
    const suffix = query.toString();
    return this.request<{ notifications: DinglinNotification[] }>('GET', `/api/v1/notifications${suffix ? '?' + suffix : ''}`)
      .then((d) => d.notifications);
  }

  getNotification(id: string) {
    return this.request<{ notification: DinglinNotification }>('GET', `/api/v1/notifications/${encodeURIComponent(id)}`)
      .then((d) => d.notification);
  }

  markAllRead(sourceId?: string) {
    return this.request<{ updated: number }>('POST', '/api/v1/notifications/read-all', {
      body: sourceId ? { source_id: sourceId } : {},
    }).then((d) => d.updated);
  }

  deleteNotification(id: string) {
    return this.request<{ deleted: boolean; id: string }>('DELETE', `/api/v1/notifications/${encodeURIComponent(id)}`);
  }

  batchNotifications(action: 'read' | 'unread' | 'delete', ids: string[]) {
    return this.request<{ action: string; affected: number }>('POST', '/api/v1/notifications/batch', { body: { action, ids } })
      .then((d) => d.affected);
  }

  clearRead(sourceId?: string) {
    return this.request<{ deleted: number }>('POST', '/api/v1/notifications/clear-read', {
      body: sourceId ? { source_id: sourceId } : {},
    }).then((d) => d.deleted);
  }

  submitReceipt(id: string, body: { action_id: string; snooze_minutes?: number; payload?: Record<string, unknown> }) {
    return this.request<{ receipt: DinglinReceipt; notification: DinglinNotification }>(
      'POST', `/api/v1/notifications/${encodeURIComponent(id)}/receipt`, { body },
    );
  }

  listReceipts(id: string) {
    return this.request<{ receipts: DinglinReceipt[] }>('GET', `/api/v1/notifications/${encodeURIComponent(id)}/receipts`)
      .then((d) => d.receipts);
  }

  listSchedules() {
    return this.request<{ schedules: DinglinSchedule[] }>('GET', '/api/v1/schedules').then((d) => d.schedules);
  }

  createSchedule(body: Record<string, unknown>) {
    return this.request<{ schedule: DinglinSchedule }>('POST', '/api/v1/schedules', { body }).then((d) => d.schedule);
  }

  updateSchedule(id: string, body: Record<string, unknown>) {
    return this.request<{ schedule: DinglinSchedule }>('PATCH', `/api/v1/schedules/${encodeURIComponent(id)}`, { body }).then((d) => d.schedule);
  }

  deleteSchedule(id: string) {
    return this.request<{ deleted: boolean }>('DELETE', `/api/v1/schedules/${encodeURIComponent(id)}`);
  }

  toggleSchedule(id: string, enabled: boolean) {
    return this.request<{ schedule: DinglinSchedule }>('POST', `/api/v1/schedules/${encodeURIComponent(id)}/toggle`, { body: { enabled } }).then((d) => d.schedule);
  }

  snoozeSchedule(id: string, minutes?: number) {
    return this.request<{ schedule: DinglinSchedule }>('POST', `/api/v1/schedules/${encodeURIComponent(id)}/snooze`, {
      body: minutes === undefined ? {} : { minutes },
    }).then((d) => d.schedule);
  }

  dismissSchedule(id: string) {
    return this.request<{ schedule: DinglinSchedule }>('POST', `/api/v1/schedules/${encodeURIComponent(id)}/dismiss`).then((d) => d.schedule);
  }

  countdownAction(id: string, action: 'start' | 'resume' | 'pause' | 'reset') {
    return this.request<{ schedule: DinglinSchedule }>('POST', `/api/v1/schedules/${encodeURIComponent(id)}/action`, { body: { action } }).then((d) => d.schedule);
  }

  listSources() {
    return this.request<{ sources: DinglinSource[] }>('GET', '/api/v1/sources').then((d) => d.sources);
  }

  createSource(body: { name: string; slug: string; kind: string; color: string; callback_url: string }) {
    return this.request<CreatedSourceResult>('POST', '/api/v1/sources', { body });
  }

  updateSource(id: string, body: Partial<{ name: string; color: string; callback_url: string; enabled: boolean }>) {
    return this.request<{ source: DinglinSource }>('PATCH', `/api/v1/sources/${encodeURIComponent(id)}`, { body }).then((d) => d.source);
  }

  rotateSourceToken(id: string) {
    return this.request<{ id: string; token: string; token_prefix: string }>('POST', `/api/v1/sources/${encodeURIComponent(id)}/rotate-token`);
  }

  deleteSource(id: string) {
    return this.request<{ deleted: boolean }>('DELETE', `/api/v1/sources/${encodeURIComponent(id)}`);
  }

  createPairingCode() {
    return this.request<PairingCodeResult>('POST', '/api/v1/pairing-codes');
  }

  pairDevice(body: { code: string; name: string; platform: 'web' | 'android'; has_gms: boolean }) {
    return this.request<PairDeviceResult>('POST', '/api/v1/devices/pair', { body, auth: false });
  }

  listDevices() {
    return this.request<{ devices: DinglinDevice[] }>('GET', '/api/v1/devices').then((d) => d.devices);
  }

  updateDevice(id: string, body: { name?: string }) {
    return this.request<{ device: DinglinDevice }>('PATCH', `/api/v1/devices/${encodeURIComponent(id)}`, { body }).then((d) => d.device);
  }

  deleteDevice(id: string) {
    return this.request<{ deleted: boolean }>('DELETE', `/api/v1/devices/${encodeURIComponent(id)}`);
  }

  testDevicePush(id: string) {
    return this.request<{ device_id: string; channel: string }>('POST', `/api/v1/devices/${encodeURIComponent(id)}/test`, { body: {} });
  }

  getSettings(): Promise<SettingsSnapshot> {
    return this.request<SettingsSnapshot>('GET', '/api/v1/settings');
  }

  updateSettings(body: Partial<DinglinSettings>) {
    return this.request<{ settings: DinglinSettings }>('PATCH', '/api/v1/settings', { body }).then((d) => d.settings);
  }

  testFeishu() {
    return this.request<{ ok: boolean; channel: string }>('POST', '/api/v1/channels/feishu/test', { body: {} });
  }

  sync(sinceSeq = 0, limit = 100) {
    return this.request<SyncPage>('GET', `/api/v1/sync?since_seq=${sinceSeq}&limit=${limit}`);
  }

  wsUrl(): string {
    const u = new URL(this.baseUrl);
    u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
    u.pathname = '/api/v1/ws';
    u.search = `?token=${encodeURIComponent(this.token)}`;
    return u.toString();
  }
}

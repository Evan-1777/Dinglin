import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppStore } from '@/state/appStore';
import type { DinglinNotification, DinglinSchedule, SyncEvent } from '@/domain/models';

function ev(seq: number, event_type: string, entity_id: string, payload: unknown): SyncEvent {
  return { seq, event_type, entity_id, payload, created_at: new Date().toISOString() };
}

function notif(id: string, overrides: Partial<DinglinNotification> = {}): DinglinNotification {
  return {
    id, seq: Number(id.replace(/\D/g, '')) || 1, priority: 'normal', title: `标题 ${id}`, body: '正文',
    status: 'unread', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function schedule(id: string, overrides: Partial<DinglinSchedule> = {}): DinglinSchedule {
  return {
    id, seq: 1, kind: 'alarm', title: '起床', priority: 'critical', schedule_type: 'once',
    timezone: 'UTC', state: 'active', snooze_minutes: 10, vibrate: true, enabled: true,
    version: 1, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function makeApi() {
  return {
    healthz: vi.fn().mockResolvedValue({ status: 'ok' }),
    listNotifications: vi.fn().mockResolvedValue([notif('1', { status: 'unread' })]),
    getNotification: vi.fn(),
    listSchedules: vi.fn().mockResolvedValue([]),
    listSources: vi.fn().mockResolvedValue([]),
    listDevices: vi.fn().mockResolvedValue([]),
    getSettings: vi.fn().mockResolvedValue({ settings: { dnd_enabled: false, dnd_start: '23:00', dnd_end: '07:00', default_snooze_minutes: 10, retention_days: 30 }, channels: { feishu_enabled: true } }),
    batchNotifications: vi.fn().mockResolvedValue(1),
    deleteNotification: vi.fn().mockResolvedValue({ deleted: true }),
    markAllRead: vi.fn().mockResolvedValue(1),
    clearRead: vi.fn().mockResolvedValue(1),
    submitReceipt: vi.fn(),
    updateCredentials: vi.fn(),
    updateSettings: vi.fn().mockResolvedValue({ dnd_enabled: true, dnd_start: '23:00', dnd_end: '07:00', default_snooze_minutes: 720, retention_days: 30 }),
  } as any;
}

function makeRinger() {
  return { startLoop: vi.fn(), stopLoop: vi.fn(), playTone: vi.fn(), dispose: vi.fn() } as any;
}

describe('AppStore', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('reduces all 10 sync events and synchronizes receipt state', () => {
    const api = makeApi();
    const ringer = makeRinger();
    const store = new AppStore({ api, ringer, realtime: false });
    store.applySyncEvent(ev(1, 'notification.created', '2', notif('2')));
    expect(store.getState().notifications.map((n) => n.id)).toContain('2');
    store.applySyncEvent(ev(2, 'notifications.read_all', 'all', { source_id: '', count: 1 }));
    expect(store.getState().notifications.every((n) => n.status === 'read')).toBe(true);
    store.applySyncEvent(ev(3, 'notifications.batch_updated', 'batch', { ids: ['2'], status: 'unread' }));
    expect(store.getState().notifications.find((n) => n.id === '2')?.status).toBe('unread');
    store.applySyncEvent(ev(4, 'notification.deleted', '2', { id: '2' }));
    expect(store.getState().notifications.some((n) => n.id === '2')).toBe(false);
    store.applySyncEvent(ev(5, 'notification.created', '3', notif('3')));
    store.applySyncEvent(ev(6, 'notification.created', '4', notif('4', { status: 'read' })));
    store.applySyncEvent(ev(7, 'notifications.batch_deleted', 'batch', { ids: ['3'] }));
    expect(store.getState().notifications.some((n) => n.id === '3')).toBe(false);
    store.applySyncEvent(ev(8, 'notifications.cleared_read', 'all', { source_id: '' }));
    expect(store.getState().notifications.some((n) => n.id === '4')).toBe(false);
    store.applySyncEvent(ev(9, 'notification.created', '1', notif('1')));
    store.applySyncEvent(ev(10, 'receipt.created', 'r1', {
      receipt: { id: 'r1', notification_id: '1', action_id: 'snooze', action_label: '延后', created_at: '2026-01-01T00:05:00Z' },
      notification: notif('1', { status: 'snoozed', snoozed_until: '2026-01-01T00:15:00Z' }),
    }));
    expect(store.getState().notifications.find((n) => n.id === '1')?.status).toBe('snoozed');
    expect(store.getState().receiptsByNotification['1']).toHaveLength(1);
    store.applySyncEvent(ev(11, 'schedule.upsert', 'sc1', schedule('sc1', { state: 'ringing' })));
    expect(store.getState().ringingAlarm?.id).toBe('sc1');
    expect(ringer.startLoop).toHaveBeenCalledTimes(1);
    store.applySyncEvent(ev(12, 'schedule.upsert', 'sc1', schedule('sc1', { state: 'completed' })));
    expect(store.getState().ringingAlarm).toBeNull();
    expect(ringer.stopLoop).toHaveBeenCalled();
    store.applySyncEvent(ev(13, 'schedule.delete', 'sc1', { id: 'sc1' }));
    expect(store.getState().schedules).toHaveLength(0);
    store.applySyncEvent(ev(14, 'device.test', 'd1', { title: 'ping' }));
    expect(store.getState().lastSeq).toBe(14);
  });

  it('rolls back optimistic notification updates on API failure', async () => {
    const api = makeApi();
    api.batchNotifications.mockRejectedValueOnce(new Error('network'));
    const store = new AppStore({ api, ringer: makeRinger(), realtime: false });
    await store.refreshAll();
    await expect(store.markNotificationRead('1', true)).rejects.toThrow('network');
    expect(store.getState().notifications.find((n) => n.id === '1')?.status).toBe('unread');
    api.deleteNotification.mockRejectedValueOnce(new Error('boom'));
    await expect(store.deleteNotification('1')).rejects.toThrow('boom');
    expect(store.getState().notifications).toHaveLength(1);
  });

  it('consumes notification deep link after login and marks it read', async () => {
    const api = makeApi();
    const replaceState = vi.fn();
    const store = new AppStore({
      api, ringer: makeRinger(), realtime: false,
      search: '?notification=1',
      replaceState,
    });
    await store.connectWithKey('http://127.0.0.1:8080', 'master-key');
    expect(store.getState().selectedNotificationId).toBe('1');
    expect(store.getState().view).toBe('inbox');
    expect(api.batchNotifications).toHaveBeenCalledWith('read', ['1']);
    expect(replaceState).toHaveBeenCalledWith('/');
  });

  it('updates notification status from submitReceipt response and saves settings delta', async () => {
    const api = makeApi();
    const updated = notif('1', { status: 'acked' });
    api.submitReceipt.mockResolvedValue({
      receipt: { id: 'r2', notification_id: '1', action_id: 'ack', action_label: '确认', created_at: '2026-01-01T00:10:00Z' },
      notification: updated,
    });
    const store = new AppStore({ api, ringer: makeRinger(), realtime: false });
    await store.refreshAll();
    await store.submitReceipt('1', 'ack');
    expect(store.getState().notifications.find((n) => n.id === '1')?.status).toBe('acked');
    expect(store.getState().receiptsByNotification['1']).toHaveLength(1);
    await store.saveSettingsDelta({ default_snooze_minutes: 720 });
    expect(api.updateSettings).toHaveBeenCalledWith({ default_snooze_minutes: 720 });
    expect(store.getState().settings.default_snooze_minutes).toBe(720);
  });

  it('fetches missing deep-linked notification and handles 404 gracefully', async () => {
    const api = makeApi();
    api.getNotification.mockResolvedValueOnce(notif('999', { status: 'unread', title: '历史通知' }));
    const replaceState = vi.fn();
    const store = new AppStore({ api, ringer: makeRinger(), realtime: false, search: '?notification=999', replaceState });
    await store.connectWithKey('http://127.0.0.1:8080', 'master-key');
    expect(api.getNotification).toHaveBeenCalledWith('999');
    expect(store.getState().selectedNotificationId).toBe('999');
    expect(store.getState().notifications.some((n) => n.id === '999')).toBe(true);
    expect(api.batchNotifications).toHaveBeenCalledWith('read', ['999']);

    const { ApiError } = await import('@/services/apiClient');
    const api404 = makeApi();
    api404.getNotification.mockRejectedValueOnce(new ApiError(404, 'not_found', 'missing'));
    const store2 = new AppStore({ api: api404, ringer: makeRinger(), realtime: false, search: '?notification=404', replaceState });
    const notices: string[] = [];
    store2.onNotice = (m) => notices.push(m);
    await store2.connectWithKey('http://127.0.0.1:8080', 'master-key');
    expect(store2.getState().selectedNotificationId).toBeNull();
    expect(notices[0]).toContain('不存在');
  });

  it('preserves concurrent sync updates on failed optimistic write and replay', async () => {
    const api = makeApi();
    let rejectReq!: (e: Error) => void;
    api.batchNotifications.mockImplementationOnce(() => new Promise((_, rej) => { rejectReq = rej; }));
    const store = new AppStore({ api, ringer: makeRinger(), realtime: false });
    await store.refreshAll();
    const pending = store.markNotificationRead('1', true);
    // Sync event replaces object reference while optimistic write is in flight.
    store.applySyncEvent(ev(2, 'notifications.batch_updated', 'batch', { ids: ['1'], status: 'snoozed' }));
    rejectReq(new Error('fail'));
    await expect(pending).rejects.toThrow('fail');
    expect(store.getState().notifications.find((n) => n.id === '1')?.status).toBe('snoozed');

    // Replaying initial created event must not overwrite already-loaded record.
    store.applySyncEvent(ev(1, 'notification.created', '1', notif('1', { status: 'unread' })), { replaying: true });
    expect(store.getState().notifications.find((n) => n.id === '1')?.status).toBe('snoozed');

    // Replaying older schedule version must not falsely ring a dismissed alarm.
    store.applySyncEvent(ev(3, 'schedule.upsert', 'sc1', schedule('sc1', { state: 'completed', enabled: false, version: 3 })));
    store.applySyncEvent(ev(2, 'schedule.upsert', 'sc1', schedule('sc1', { state: 'ringing', version: 2 })), { replaying: true });
    expect(store.getState().ringingAlarm).toBeNull();
    expect(store.getState().schedules.find((s) => s.id === 'sc1')?.version).toBe(3);
  });

  it('ignores slow out-of-order settings PATCH responses', async () => {
    const api = makeApi();
    let resolveSlow!: (v: unknown) => void;
    let resolveFast!: (v: unknown) => void;
    api.updateSettings
      .mockImplementationOnce(() => new Promise((r) => { resolveSlow = r; }))
      .mockImplementationOnce(() => new Promise((r) => { resolveFast = r; }));
    const store = new AppStore({ api, ringer: makeRinger(), realtime: false });
    const slow = store.saveSettingsDelta({ default_snooze_minutes: 20 });
    const fast = store.saveSettingsDelta({ default_snooze_minutes: 90 });
    resolveFast({ dnd_enabled: false, dnd_start: '23:00', dnd_end: '07:00', default_snooze_minutes: 90, retention_days: 30 });
    await fast;
    resolveSlow({ dnd_enabled: false, dnd_start: '23:00', dnd_end: '07:00', default_snooze_minutes: 20, retention_days: 30 });
    await slow;
    expect(store.getState().settings.default_snooze_minutes).toBe(90);
  });
});

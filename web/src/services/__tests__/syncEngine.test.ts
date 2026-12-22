import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClient, ApiError } from '@/services/apiClient';
import { SyncEngine, normalizeSyncEvent } from '@/services/syncEngine';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

class MockWebSocket {
  static instances: MockWebSocket[] = [];
  url: string;
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev: unknown) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  sent: string[] = [];
  closed = false;
  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }
  send(data: string) { this.sent.push(data); }
  close() { this.closed = true; this.onclose?.({}); }
  open() { this.onopen?.({}); }
  push(data: unknown) { this.onmessage?.({ data: JSON.stringify(data) }); }
}

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('ApiClient', () => {
  it('parses backend error response and sends only provided PATCH fields', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(400, { error: { code: 'validation_error', message: '字段非法' } }))
      .mockResolvedValueOnce(jsonResponse(200, { settings: { default_snooze_minutes: 720 } }));
    vi.stubGlobal('fetch', fetchMock);
    const api = new ApiClient('http://127.0.0.1:8080/', 'master-key');
    await expect(api.updateSettings({ default_snooze_minutes: 720 })).rejects.toMatchObject({
      status: 400, code: 'validation_error', message: '字段非法',
    } satisfies Partial<ApiError>);
    const res = await api.updateSettings({ default_snooze_minutes: 720 });
    expect(res.default_snooze_minutes).toBe(720);
    const [, init] = fetchMock.mock.calls[1];
    expect(init?.body).toBe(JSON.stringify({ default_snooze_minutes: 720 }));
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer master-key');
  });
});

describe('SyncEngine', () => {
  it('normalizes payload and data frames', () => {
    expect(normalizeSyncEvent({ seq: 1, event_type: 'notification.created', entity_id: 'n1', payload: '{"id":"n1"}' })?.payload)
      .toEqual({ id: 'n1' });
    expect(normalizeSyncEvent({ seq: 2, event_type: 'schedule.upsert', entity_id: 's1', data: { kind: 'alarm' } })?.payload)
      .toEqual({ kind: 'alarm' });
    expect(normalizeSyncEvent({ seq: 3, event_type: '' })).toBeNull();
  });

  it('catches up monotonically, sends 30s pings and reconnects with backoff', async () => {
    vi.useFakeTimers();
    MockWebSocket.instances = [];
    const pages = [
      { events: [{ seq: 1, event_type: 'notification.created', entity_id: 'n1', payload: { id: 'n1' } }], latest_seq: 1, has_more: true },
      { events: [{ seq: 2, event_type: 'notification.deleted', entity_id: 'n2', data: { id: 'n2' } }], latest_seq: 2, has_more: false },
    ];
    let pageIdx = 0;
    const fetchMock = vi.fn().mockImplementation(async () => jsonResponse(200, pages[Math.min(pageIdx++, pages.length - 1)]));
    vi.stubGlobal('fetch', fetchMock);
    const api = new ApiClient('http://127.0.0.1:8080', 'master-key');
    const events: string[] = [];
    const statuses: string[] = [];
    const engine = new SyncEngine(api, {
      onEvent: (ev) => events.push(ev.event_type),
      onStatus: (s) => statuses.push(s),
      WebSocketCtor: MockWebSocket as any,
      now: () => 12345,
    });

    await engine.start();
    expect(engine.lastSeq).toBe(2);
    expect(events).toEqual(['notification.created', 'notification.deleted']);
    expect(MockWebSocket.instances).toHaveLength(1);
    expect(MockWebSocket.instances[0].url).toContain('/api/v1/ws?token=master-key');
    MockWebSocket.instances[0].open();
    expect(statuses).toContain('connected');

    vi.advanceTimersByTime(30_000);
    expect(MockWebSocket.instances[0].sent).toEqual([JSON.stringify({ type: 'ping', ts: 12345 })]);

    MockWebSocket.instances[0].push({ type: 'event', seq: 5, event_type: 'schedule.upsert', entity_id: 's1', data: { id: 's1' } });
    expect(engine.lastSeq).toBe(5);
    expect(events.at(-1)).toBe('schedule.upsert');

    MockWebSocket.instances[0].close();
    expect(statuses.at(-1)).toBe('reconnecting');
    await vi.advanceTimersByTimeAsync(2000);
    expect(MockWebSocket.instances.length).toBeGreaterThanOrEqual(2);
    engine.stop();
  });
});

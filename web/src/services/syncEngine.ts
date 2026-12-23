import type { ConnectionStatus, SyncEvent } from '@/domain/models';
import type { ApiClient } from '@/services/apiClient';

const PING_INTERVAL_MS = 30_000;
const BACKOFF_SECONDS = [2, 4, 8, 30];

type WebSocketLike = {
  send(data: string): void;
  close(): void;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  onerror: ((ev: unknown) => void) | null;
};

type WebSocketCtor = new (url: string) => WebSocketLike;

export function normalizeSyncEvent(raw: any): SyncEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const seq = Number(raw.seq ?? 0);
  const eventType = typeof raw.event_type === 'string' ? raw.event_type : '';
  if (!eventType) return null;
  let payload = raw.payload ?? raw.data ?? null;
  if (typeof payload === 'string') {
    try { payload = JSON.parse(payload); } catch { payload = null; }
  }
  return {
    seq,
    event_type: eventType,
    entity_id: typeof raw.entity_id === 'string' ? raw.entity_id : '',
    payload,
    created_at: typeof raw.created_at === 'string' ? raw.created_at : new Date().toISOString(),
  };
}

export interface SyncEventMeta {
  replaying: boolean;
}

export interface SyncEngineOptions {
  onEvent: (event: SyncEvent, meta?: SyncEventMeta) => void;
  onStatus?: (status: ConnectionStatus) => void;
  WebSocketCtor?: WebSocketCtor;
  now?: () => number;
}

export class SyncEngine {
  private api: ApiClient;
  private opts: SyncEngineOptions;
  private ws: WebSocketLike | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private catchUpPromise: Promise<void> | null = null;
  private catchUpAgain = false;
  private pendingWsEvents: SyncEvent[] = [];
  private stopped = true;
  private backoffIndex = 0;
  private wsCtor: WebSocketCtor;
  lastSeq = 0;

  constructor(api: ApiClient, opts: SyncEngineOptions) {
    this.api = api;
    this.opts = opts;
    this.wsCtor = opts.WebSocketCtor ?? (globalThis.WebSocket as unknown as WebSocketCtor);
  }

  setLastSeq(seq: number) {
    if (Number.isFinite(seq) && seq > this.lastSeq) this.lastSeq = seq;
  }

  private emit(event: SyncEvent, replaying: boolean) {
    // Deduplicate persisted events already applied; ephemeral events (seq === 0) pass through.
    if (event.seq > 0 && event.seq <= this.lastSeq) return;
    this.setLastSeq(event.seq);
    this.opts.onEvent(event, { replaying });
  }

  private status(status: ConnectionStatus) {
    this.opts.onStatus?.(status);
  }

  async catchUp(): Promise<void> {
    if (this.catchUpPromise) {
      this.catchUpAgain = true;
      return this.catchUpPromise;
    }
    const run = async () => {
      try {
        do {
          this.catchUpAgain = false;
          for (;;) {
            if (this.stopped) return;
            const page = await this.api.sync(this.lastSeq, 100);
            for (const raw of page.events ?? []) {
              const ev = normalizeSyncEvent(raw);
              if (ev) this.emit(ev, true);
            }
            if (typeof page.latest_seq === 'number') this.setLastSeq(page.latest_seq);
            if (!page.has_more) break;
          }
        } while (this.catchUpAgain && !this.stopped);
      } finally {
        // Flush WS events received during catch-up in seq order so none are dropped by eager lastSeq advancement.
        const buffered = this.pendingWsEvents.splice(0).sort((a, b) => a.seq - b.seq);
        this.catchUpPromise = null;
        this.catchUpAgain = false;
        if (!this.stopped) {
          for (const ev of buffered) this.emit(ev, false);
        }
      }
    };
    this.catchUpPromise = run();
    return this.catchUpPromise;
  }

  async start(): Promise<void> {
    this.stopped = false;
    this.backoffIndex = 0;
    await this.connect();
  }

  stop() {
    this.stopped = true;
    this.pendingWsEvents = [];
    this.clearTimers();
    if (this.ws) {
      try { this.ws.close(); } catch { /* ignore */ }
      this.ws = null;
    }
    this.status('disconnected');
  }

  private clearTimers() {
    if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null; }
    if (this.retryTimer) { clearTimeout(this.retryTimer); this.retryTimer = null; }
  }

  private async connect() {
    if (this.stopped) return;
    this.status(this.backoffIndex === 0 ? 'connecting' : 'reconnecting');
    try {
      await this.catchUp();
      if (this.stopped) return;
      const ws = new this.wsCtor(this.api.wsUrl());
      this.ws = ws;
      ws.onopen = () => {
        if (this.stopped) { ws.close(); return; }
        this.backoffIndex = 0;
        this.status('connected');
        // Catch up once more to close any gap between HTTP catch-up and WS upgrade.
        void this.catchUp().catch(() => {});
        if (this.pingTimer) clearInterval(this.pingTimer);
        this.pingTimer = setInterval(() => {
          try { ws.send(JSON.stringify({ type: 'ping', ts: (this.opts.now ?? Date.now)() })); } catch { /* ignore */ }
        }, PING_INTERVAL_MS);
      };
      ws.onmessage = (ev) => {
        let frame: any;
        try { frame = JSON.parse(String(ev.data)); } catch { return; }
        if (frame?.type !== 'event') return;
        const normalized = normalizeSyncEvent(frame);
        if (!normalized) return;
        // Buffer live WS events while catch-up is running so an out-of-order seq never skips an earlier page item.
        if (this.catchUpPromise) {
          this.pendingWsEvents.push(normalized);
          return;
        }
        // If a persisted seq jumps ahead of lastSeq + 1, trigger catch-up instead of dropping any skipped seq.
        if (normalized.seq > 0 && this.lastSeq > 0 && normalized.seq > this.lastSeq + 1) {
          this.pendingWsEvents.push(normalized);
          void this.catchUp().catch(() => {});
          return;
        }
        this.emit(normalized, false);
      };
      const onDisconnect = () => {
        if (this.ws === ws) {
          this.ws = null;
          try { ws.close(); } catch { /* ignore */ }
        }
        if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null; }
        if (this.stopped) return;
        this.scheduleReconnect();
      };
      ws.onclose = onDisconnect;
      ws.onerror = onDisconnect;
    } catch {
      if (!this.stopped) this.scheduleReconnect();
    }
  }

  private scheduleReconnect() {
    if (this.retryTimer || this.stopped) return;
    const seconds = BACKOFF_SECONDS[Math.min(this.backoffIndex, BACKOFF_SECONDS.length - 1)];
    this.backoffIndex = Math.min(this.backoffIndex + 1, BACKOFF_SECONDS.length - 1);
    this.status('reconnecting');
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.connect();
    }, seconds * 1000);
  }
}

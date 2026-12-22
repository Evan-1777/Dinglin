export type Priority = 'silent' | 'normal' | 'critical';
export type NotificationStatus = 'unread' | 'read' | 'acked' | 'snoozed' | 'dismissed';
export type ScheduleKind = 'scheduled_notification' | 'alarm' | 'countdown';
export type ScheduleType = 'once' | 'cron' | 'duration';
export type ScheduleState = 'active' | 'paused' | 'ringing' | 'completed' | 'cancelled';
export type SourceKind = 'webhook' | 'agent';
export type Platform = 'android' | 'web';
export type PushMode = 'fcm' | 'ws' | 'web';
export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';
export type ThemePreference = 'system' | 'light' | 'dark';
export type AppView = 'inbox' | 'schedules' | 'integrations' | 'settings';

export interface QuickAction {
  id: string;
  label: string;
  style?: string;
  payload?: Record<string, unknown>;
}

export interface DinglinNotification {
  id: string;
  seq: number;
  source_id?: string;
  idempotency_key?: string;
  occurrence_key?: string;
  priority: Priority;
  title: string;
  body: string;
  category?: string;
  actions?: QuickAction[];
  metadata?: Record<string, unknown>;
  callback_url?: string;
  status: NotificationStatus;
  snoozed_until?: string;
  expires_at?: string;
  created_at: string;
  updated_at: string;
}

export interface DinglinReceipt {
  id: string;
  notification_id: string;
  device_id?: string;
  action_id: string;
  action_label?: string;
  payload?: Record<string, unknown>;
  created_at: string;
}

export interface DinglinSchedule {
  id: string;
  seq: number;
  source_id?: string;
  source_notification_id?: string;
  kind: ScheduleKind;
  title: string;
  body?: string;
  priority: Priority;
  schedule_type: ScheduleType;
  fire_at?: string;
  cron_expr?: string;
  timezone: string;
  duration_sec?: number;
  target_at?: string;
  remaining_sec?: number;
  state: ScheduleState;
  snooze_minutes: number;
  sound_profile?: string;
  vibrate: boolean;
  enabled: boolean;
  next_fire_at?: string;
  version: number;
  deleted_at?: string;
  created_at: string;
  updated_at: string;
}

export interface DinglinSource {
  id: string;
  slug: string;
  name: string;
  kind: SourceKind;
  color: string;
  token_prefix: string;
  callback_url: string;
  enabled: boolean;
  created_at: string;
  updated_at: string;
}

export interface DinglinDevice {
  id: string;
  name: string;
  platform: Platform;
  fcm_token?: string;
  has_gms: boolean;
  push_mode: PushMode;
  online: boolean;
  last_seen_at?: string;
  created_at: string;
}

export interface DinglinSettings {
  dnd_enabled: boolean;
  dnd_start: string;
  dnd_end: string;
  default_snooze_minutes: number;
  retention_days: number;
}

export interface DinglinChannels {
  feishu_enabled: boolean;
}

export interface SettingsSnapshot {
  settings: DinglinSettings;
  channels: DinglinChannels;
}

export interface PairingCodeResult {
  code: string;
  expires_at: string;
  ttl_sec: number;
}

export interface PairDeviceResult {
  device: DinglinDevice;
  device_id: string;
  device_token: string;
}

export interface CreatedSourceResult {
  source: DinglinSource;
  token: string;
  callback_secret: string;
}

export interface SyncEvent {
  seq: number;
  event_type: string;
  entity_id: string;
  payload: unknown;
  created_at: string;
}

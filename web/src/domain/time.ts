import type { DinglinSettings, DinglinSchedule } from '@/domain/models';

function parseHm(value: string): number | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

export function formatAbsolute(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatRelative(iso: string, now = Date.now()): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '—';
  const diffSec = Math.round((t - now) / 1000);
  const abs = Math.abs(diffSec);
  if (abs < 45) return '刚刚';
  const suffix = diffSec >= 0 ? '后' : '前';
  if (abs < 3600) return `${Math.max(1, Math.round(abs / 60))} 分钟${suffix}`;
  if (abs < 86400) return `${Math.round(abs / 3600)} 小时${suffix}`;
  if (abs < 86400 * 7) return `${Math.round(abs / 86400)} 天${suffix}`;
  return formatAbsolute(iso).slice(0, 10);
}

export function formatHms(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

export function countdownRemainingSec(schedule: DinglinSchedule, now = Date.now()): number {
  if (schedule.state === 'completed' || schedule.state === 'cancelled') return 0;
  if (schedule.target_at) {
    const raw = Math.max(0, Math.ceil((new Date(schedule.target_at).getTime() - now) / 1000));
    return schedule.duration_sec && schedule.duration_sec > 0 ? Math.min(schedule.duration_sec, raw) : raw;
  }
  return Math.max(0, schedule.remaining_sec ?? 0);
}

export function isWithinDnd(settings: DinglinSettings, now = new Date()): boolean {
  if (!settings.dnd_enabled) return false;
  const start = parseHm(settings.dnd_start);
  const end = parseHm(settings.dnd_end);
  if (start === null || end === null) return false;
  const current = now.getHours() * 60 + now.getMinutes();
  if (start <= end) return current >= start && current < end;
  return current >= start || current < end;
}

export function minutesUntilTomorrowMorning(now = new Date(), hour = 9): number {
  const target = new Date(now);
  target.setDate(target.getDate() + 1);
  target.setHours(hour, 0, 0, 0);
  return Math.max(1, Math.ceil((target.getTime() - now.getTime()) / 60000));
}

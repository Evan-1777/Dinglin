import { describe, expect, it } from 'vitest';
import { decodeFriendlyCron, describeCron, encodeFriendlyCron, isValidCron, localTimezone } from '@/domain/cron';
import { countdownRemainingSec, formatHms, formatRelative, isWithinDnd, minutesUntilTomorrowMorning } from '@/domain/time';
import { gatewaySchema, pairingSchema, scheduleSchema, settingsPatchSchema, sourceSchema, sourceUpdateSchema } from '@/domain/validation';
import type { DinglinSchedule, DinglinSettings } from '@/domain/models';

describe('Cron presets', () => {
  it('round-trips all presets', () => {
    const cases = [
      { preset: 'daily' as const, days: [], expected: '0 8 * * *' },
      { preset: 'weekdays' as const, days: [], expected: '30 9 * * 1-5' },
      { preset: 'weekend' as const, days: [], expected: '0 10 * * 0,6' },
      { preset: 'weekly' as const, days: [1, 3, 5], expected: '15 7 * * 1,3,5' },
    ];
    for (const c of cases) {
      const expr = encodeFriendlyCron(c.preset, c.preset === 'weekdays' ? 9 : c.preset === 'weekend' ? 10 : c.preset === 'weekly' ? 7 : 8, c.preset === 'weekdays' ? 30 : c.preset === 'weekly' ? 15 : 0, c.days);
      expect(expr).toBe(c.expected);
      const decoded = decodeFriendlyCron(expr);
      expect(decoded.preset).toBe(c.preset);
      expect(decoded.cron).toBe(expr);
      expect(isValidCron(expr)).toBe(true);
    }
    expect(describeCron('30 9 * * 1-5')).toBe('工作日 09:30');
    expect(describeCron('0 8 * * *')).toBe('每天 08:00');
    expect(describeCron('15 7 * * 1,3,5')).toBe('每周一、三、五 07:15');
    expect(localTimezone().length).toBeGreaterThan(0);
  });

  it('rejects invalid cron expressions', () => {
    for (const bad of ['* * *', '60 8 * * *', '0 24 * * *', '0 8 32 * *', '0 8 * 13 *', '0 8 * * 9', 'abc']) {
      expect(isValidCron(bad)).toBe(false);
    }
    expect(decodeFriendlyCron('60 8 * * *').preset).toBe('custom');
  });
});

describe('Time & DND', () => {
  const base: DinglinSettings = {
    dnd_enabled: true,
    dnd_start: '23:00',
    dnd_end: '07:00',
    default_snooze_minutes: 10,
    retention_days: 30,
  };
  const at = (h: number, m: number) => new Date(2026, 0, 2, h, m, 0);

  it('handles cross-midnight and same-day DND boundaries', () => {
    expect(isWithinDnd(base, at(23, 0))).toBe(true);
    expect(isWithinDnd(base, at(3, 30))).toBe(true);
    expect(isWithinDnd(base, at(6, 59))).toBe(true);
    expect(isWithinDnd(base, at(7, 0))).toBe(false);
    expect(isWithinDnd(base, at(22, 59))).toBe(false);
    expect(isWithinDnd({ ...base, dnd_enabled: false }, at(23, 30))).toBe(false);
    const day = { ...base, dnd_start: '13:00', dnd_end: '14:30' };
    expect(isWithinDnd(day, at(12, 59))).toBe(false);
    expect(isWithinDnd(day, at(13, 0))).toBe(true);
    expect(isWithinDnd(day, at(14, 29))).toBe(true);
    expect(isWithinDnd(day, at(14, 30))).toBe(false);
  });

  it('computes countdown, hms, relative time and tomorrow morning', () => {
    const schedule = {
      target_at: '2026-01-02T09:00:00.000Z',
      remaining_sec: 900,
      state: 'active',
    } as DinglinSchedule;
    const now = new Date('2026-01-02T08:59:30.000Z').getTime();
    expect(countdownRemainingSec(schedule, now)).toBe(30);
    expect(formatHms(3665)).toBe('01:01:05');
    expect(formatRelative('2026-01-02T08:59:00.000Z', now)).toBe('刚刚');
    expect(formatRelative('2026-01-01T08:00:00.000Z', now)).toBe('1 天前');
    const morning = minutesUntilTomorrowMorning(new Date(2026, 0, 2, 22, 30), 9);
    expect(morning).toBe(630);
  });
});

describe('Zod validation', () => {
  it('validates gateway, pairing, source and settings boundaries', () => {
    expect(gatewaySchema.safeParse({ serverUrl: 'http://127.0.0.1:8080', token: 'key' }).success).toBe(true);
    expect(gatewaySchema.safeParse({ serverUrl: 'ftp://x', token: '' }).success).toBe(false);
    expect(pairingSchema.safeParse({ code: '482910', name: 'Chrome' }).success).toBe(true);
    expect(pairingSchema.safeParse({ code: '123', name: '' }).success).toBe(false);
    expect(sourceSchema.safeParse({ name: 'CI', slug: 'ci_hook', kind: 'webhook', color: '#14161A', callback_url: 'https://example.com/cb' }).success).toBe(true);
    expect(sourceSchema.safeParse({ name: 'CI', slug: 'Bad Slug', kind: 'webhook', color: '', callback_url: '' }).success).toBe(false);
    expect(sourceSchema.safeParse({ name: 'CI', slug: 'ci', kind: 'webhook', color: 'red', callback_url: '' }).success).toBe(false);
    expect(sourceSchema.safeParse({ name: 'CI', slug: 'ci', kind: 'webhook', color: '', callback_url: 'ftp://bad' }).success).toBe(false);
    expect(sourceUpdateSchema.safeParse({ name: 'CI', color: '#000000', callback_url: '', enabled: true }).success).toBe(true);
    expect(settingsPatchSchema.safeParse({ dnd_start: '25:00' }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ default_snooze_minutes: 1441 }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ default_snooze_minutes: 1440, retention_days: 3650 }).success).toBe(true);
    expect(scheduleSchema.safeParse({ kind: 'alarm', title: '起床', schedule_type: 'cron', cron_expr: '0 7 * * 1-5', timezone: 'Asia/Shanghai' }).success).toBe(true);
    expect(scheduleSchema.safeParse({ kind: 'alarm', title: '起床', schedule_type: 'cron', cron_expr: 'bad', timezone: 'UTC' }).success).toBe(false);
    expect(scheduleSchema.safeParse({ kind: 'countdown', title: '专注', schedule_type: 'duration', duration_sec: 0, timezone: 'UTC' }).success).toBe(false);
  });
});

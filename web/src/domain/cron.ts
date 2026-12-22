const WEEKDAY_NAMES = ['日', '一', '二', '三', '四', '五', '六'];

function validField(field: string, min: number, max: number): boolean {
  return field.split(',').every((part) => {
    const [range, stepRaw] = part.split('/');
    if (stepRaw !== undefined && (!/^\d+$/.test(stepRaw) || Number(stepRaw) <= 0)) return false;
    if (range === '*') return true;
    const bounds = range.split('-');
    if (bounds.length > 2) return false;
    return bounds.every((n) => /^\d+$/.test(n) && Number(n) >= min && Number(n) <= max);
  });
}

export function isValidCron(expr: string): boolean {
  const fields = expr.trim().split(/\s+/);
  if (fields.length !== 5) return false;
  return validField(fields[0], 0, 59)
    && validField(fields[1], 0, 23)
    && validField(fields[2], 1, 31)
    && validField(fields[3], 1, 12)
    && validField(fields[4], 0, 7);
}

export type FriendlyPreset = 'daily' | 'weekdays' | 'weekend' | 'weekly' | 'custom';

export interface FriendlySchedule {
  preset: FriendlyPreset;
  hour: number;
  minute: number;
  days: number[];
  cron: string;
}

export function encodeFriendlyCron(
  preset: Exclude<FriendlyPreset, 'custom'>,
  hour: number,
  minute: number,
  days: number[] = [],
): string {
  const h = Math.min(23, Math.max(0, Math.floor(hour)));
  const m = Math.min(59, Math.max(0, Math.floor(minute)));
  const time = `${m} ${h}`;
  switch (preset) {
    case 'daily': return `${time} * * *`;
    case 'weekdays': return `${time} * * 1-5`;
    case 'weekend': return `${time} * * 0,6`;
    case 'weekly': {
      const sorted = [...new Set(days)].filter((d) => d >= 0 && d <= 6).sort((a, b) => a - b);
      return `${time} * * ${sorted.length ? sorted.join(',') : '1'}`;
    }
  }
}

export function decodeFriendlyCron(expr: string): FriendlySchedule {
  const fallback: FriendlySchedule = { preset: 'custom', hour: 8, minute: 0, days: [], cron: expr };
  if (!isValidCron(expr)) return fallback;
  const [minRaw, hourRaw, dom, month, dow] = expr.trim().split(/\s+/);
  if (dom !== '*' || month !== '*' || !/^\d+$/.test(minRaw) || !/^\d+$/.test(hourRaw)) return fallback;
  const minute = Number(minRaw);
  const hour = Number(hourRaw);
  if (dow === '*') return { preset: 'daily', hour, minute, days: [], cron: expr };
  if (dow === '1-5') return { preset: 'weekdays', hour, minute, days: [1, 2, 3, 4, 5], cron: expr };
  if (dow === '0,6' || dow === '6,0') return { preset: 'weekend', hour, minute, days: [0, 6], cron: expr };
  if (/^(\d)(,\d)*$/.test(dow)) {
    const days = [...new Set(dow.split(',').map(Number).map((d) => (d === 7 ? 0 : d)))].sort((a, b) => a - b);
    if (days.length && days.every((d) => d >= 0 && d <= 6)) {
      return { preset: 'weekly', hour, minute, days, cron: expr };
    }
  }
  return fallback;
}

export function describeCron(expr: string): string {
  if (!isValidCron(expr)) return '自定义 Cron';
  const parsed = decodeFriendlyCron(expr);
  const time = `${String(parsed.hour).padStart(2, '0')}:${String(parsed.minute).padStart(2, '0')}`;
  switch (parsed.preset) {
    case 'daily': return `每天 ${time}`;
    case 'weekdays': return `工作日 ${time}`;
    case 'weekend': return `周末 ${time}`;
    case 'weekly': return `每周${parsed.days.map((d) => WEEKDAY_NAMES[d]).join('、')} ${time}`;
    default: return `自定义 ${expr}`;
  }
}

export function localTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

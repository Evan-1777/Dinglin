import { z } from 'zod';

export const slugSchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,62}$/, 'Slug 只能包含小写字母、数字、下划线和连字符');
export const colorSchema = z.union([
  z.literal(''),
  z.string().regex(/^#[0-9a-fA-F]{6}$/, '颜色需为 #RRGGBB'),
]);
export const callbackUrlSchema = z.union([
  z.literal(''),
  z.string().url('回调地址需为合法 URL').refine((v) => /^https?:\/\//i.test(v), '仅支持 http/https'),
]);
export const hhmmSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, '时间格式为 HH:MM');
export const cronFieldSchema = z.string().trim().min(1);

export const gatewaySchema = z.object({
  serverUrl: z.string().trim().url('网关地址需为合法 URL').refine((v) => /^https?:\/\//i.test(v), '仅支持 http/https'),
  token: z.string().trim().min(1, '请输入主密钥或设备令牌'),
});

export const pairingSchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, '配对码为 6 位数字'),
  name: z.string().trim().min(1, '请输入设备名称'),
});

export const sourceSchema = z.object({
  name: z.string().trim().min(1, '请输入来源名称'),
  slug: slugSchema,
  kind: z.enum(['webhook', 'agent']),
  color: colorSchema,
  callback_url: callbackUrlSchema,
});

export const sourceUpdateSchema = z.object({
  name: z.string().trim().min(1, '请输入来源名称'),
  color: colorSchema,
  callback_url: callbackUrlSchema,
  enabled: z.boolean(),
});

export const scheduleSchema = z.object({
  kind: z.enum(['scheduled_notification', 'alarm', 'countdown']),
  title: z.string().trim().min(1, '请输入标题'),
  body: z.string().optional().default(''),
  priority: z.enum(['silent', 'normal', 'critical']).default('normal'),
  schedule_type: z.enum(['once', 'cron', 'duration']),
  fire_at: z.string().optional(),
  cron_expr: z.string().optional(),
  timezone: z.string().trim().min(1),
  duration_sec: z.number().int().positive().optional(),
  snooze_minutes: z.number().int('延后时长需为整数').min(1, '至少 1 分钟').max(1440, '最多 1440 分钟').optional(),
  sound_profile: z.string().optional(),
  vibrate: z.boolean().optional(),
  enabled: z.boolean().optional(),
  auto_start: z.boolean().optional(),
}).superRefine((val, ctx) => {
  if (val.kind === 'countdown') {
    if (val.schedule_type !== 'duration' || !val.duration_sec || val.duration_sec <= 0) {
      ctx.addIssue({ code: 'custom', path: ['duration_sec'], message: '请输入正整数时长（秒）' });
    }
    return;
  }
  if (val.schedule_type === 'once' && !val.fire_at) {
    ctx.addIssue({ code: 'custom', path: ['fire_at'], message: '请选择触发时间' });
  }
  if (val.schedule_type === 'cron') {
    if (!val.cron_expr || val.cron_expr.trim().split(/\s+/).length !== 5) {
      ctx.addIssue({ code: 'custom', path: ['cron_expr'], message: '请输入标准 5 字段 Cron' });
    }
  }
});

export const settingsPatchSchema = z.object({
  dnd_enabled: z.boolean().optional(),
  dnd_start: hhmmSchema.optional(),
  dnd_end: hhmmSchema.optional(),
  default_snooze_minutes: z.number().int().min(1).max(1440).optional(),
  retention_days: z.number().int().min(1).max(3650).optional(),
});

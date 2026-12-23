import { useEffect, useRef, useState } from 'react';
import { Dialog, Switch } from 'radix-ui';
import { X } from 'lucide-react';
import type { DinglinSchedule, Priority, ScheduleKind, ScheduleType } from '@/domain/models';
import { decodeFriendlyCron, describeCron, encodeFriendlyCron, isValidCron, localTimezone } from '@/domain/cron';
import { scheduleSchema } from '@/domain/validation';
import { CapsuleTabs } from '@/components/ui/CapsuleTabs';
import { useToast } from '@/components/ui/ToastViewport';
import { appStore } from '@/state/appStore';

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
type Preset = 'daily' | 'weekdays' | 'weekend' | 'weekly' | 'custom';

function toLocalInput(iso?: string): string {
  if (!iso) {
    const d = new Date(Date.now() + 3600_000);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: DinglinSchedule | null;
}

export function ScheduleFormModal({ open, onOpenChange, editing }: Props) {
  const { showToast } = useToast();
  const [kind, setKind] = useState<ScheduleKind>('alarm');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [priority, setPriority] = useState<Priority>('normal');
  const [scheduleType, setScheduleType] = useState<ScheduleType>('once');
  const [fireAt, setFireAt] = useState(toLocalInput());
  const [preset, setPreset] = useState<Preset>('daily');
  const [hour, setHour] = useState(8);
  const [minute, setMinute] = useState(0);
  const [days, setDays] = useState<number[]>([1]);
  const [cronExpr, setCronExpr] = useState('0 8 * * *');
  const [timezone, setTimezone] = useState(localTimezone);
  const [snoozeMinutes, setSnoozeMinutes] = useState(10);
  const [soundProfile, setSoundProfile] = useState('default');
  const [vibrate, setVibrate] = useState(true);
  const [hours, setHours] = useState(0);
  const [minutes, setMinutes] = useState(25);
  const [seconds, setSeconds] = useState(0);
  const [autoStart, setAutoStart] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const fireAtRef = useRef<HTMLInputElement>(null);
  const cronRef = useRef<HTMLInputElement>(null);
  const durationRef = useRef<HTMLInputElement>(null);
  const snoozeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setKind(editing.kind);
      setTitle(editing.title);
      setBody(editing.body ?? '');
      setPriority(editing.priority);
      setScheduleType(editing.schedule_type);
      setFireAt(toLocalInput(editing.fire_at));
      setTimezone(editing.timezone || localTimezone());
      setSnoozeMinutes(editing.snooze_minutes || 10);
      setSoundProfile(editing.sound_profile ?? 'default');
      setVibrate(editing.vibrate);
      const total = editing.duration_sec ?? 0;
      setHours(Math.floor(total / 3600));
      setMinutes(Math.floor((total % 3600) / 60));
      setSeconds(total % 60);
      setAutoStart(true);
      if (editing.cron_expr) {
        setCronExpr(editing.cron_expr);
        const decoded = decodeFriendlyCron(editing.cron_expr);
        setPreset(decoded.preset);
        setHour(decoded.hour);
        setMinute(decoded.minute);
        setDays(decoded.days);
      } else {
        setPreset('daily');
      }
    } else {
      setKind('alarm');
      setTitle('');
      setBody('');
      setPriority('normal');
      setScheduleType('once');
      setFireAt(toLocalInput());
      setPreset('daily');
      setHour(8);
      setMinute(0);
      setDays([1]);
      setCronExpr('0 8 * * *');
      setTimezone(localTimezone());
      setSnoozeMinutes(10);
      setSoundProfile('default');
      setVibrate(true);
      setHours(0);
      setMinutes(25);
      setSeconds(0);
      setAutoStart(true);
    }
    setErrors({});
  }, [open, editing]);

  const effectiveCron = preset === 'custom' ? cronExpr : encodeFriendlyCron(preset, hour, minute, days);
  const durationSec = hours * 3600 + minutes * 60 + seconds;

  const validate = () => {
    const payload: Record<string, unknown> = {
      kind,
      title,
      body,
      priority: kind === 'alarm' ? 'critical' : priority,
      schedule_type: kind === 'countdown' ? 'duration' : scheduleType,
      timezone,
      snooze_minutes: snoozeMinutes,
      sound_profile: soundProfile,
      vibrate,
    };
    if (kind === 'countdown') {
      payload.duration_sec = durationSec;
      if (!editing) {
        payload.auto_start = autoStart;
        payload.enabled = autoStart;
      }
    } else if (scheduleType === 'once') {
      const d = new Date(fireAt);
      payload.fire_at = Number.isNaN(d.getTime()) ? '' : d.toISOString();
    } else {
      payload.cron_expr = effectiveCron;
    }
    const parsed = scheduleSchema.safeParse(payload);
    const next: Record<string, string> = {};
    if (!parsed.success) {
      parsed.error.issues.forEach((i) => { next[String(i.path[0])] = i.message; });
    }
    if (kind !== 'countdown' && scheduleType === 'cron' && !isValidCron(String(payload.cron_expr ?? '')) && !next.cron_expr) {
      next.cron_expr = 'Cron 表达式非法';
    }
    if (Object.keys(next).length > 0) {
      setErrors(next);
      window.setTimeout(() => {
        if (next.title) titleRef.current?.focus();
        else if (next.fire_at) fireAtRef.current?.focus();
        else if (next.cron_expr) cronRef.current?.focus();
        else if (next.duration_sec) durationRef.current?.focus();
        else if (next.snooze_minutes) snoozeRef.current?.focus();
      }, 0);
      return null;
    }
    return payload;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = validate();
    if (!payload || busy) return;
    setBusy(true);
    try {
      if (editing) await appStore.updateSchedule(editing.id, payload);
      else await appStore.createSchedule(payload);
      showToast(editing ? '调度已保存' : '调度已创建', 'success');
      onOpenChange(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存失败', 'danger');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="modal-overlay" />
        <Dialog.Content className="modal-card" aria-describedby={undefined}>
          <div className="modal-head">
            <Dialog.Title className="modal-title">{editing ? '编辑调度' : '新建调度'}</Dialog.Title>
            <Dialog.Close asChild>
              <button type="button" className="icon-action" aria-label="关闭"><X size={16} strokeWidth={1.75} /></button>
            </Dialog.Close>
          </div>
          <form className="modal-form" onSubmit={submit} noValidate>
            {editing ? (
              <div className="row gap-2">
                <span className="detail-tag">{kind === 'alarm' ? '闹钟' : kind === 'countdown' ? '倒计时' : '提醒'}</span>
              </div>
            ) : (
              <CapsuleTabs<ScheduleKind>
                ariaLabel="调度类型"
                value={kind}
                onChange={(v) => { setKind(v); setScheduleType(v === 'countdown' ? 'duration' : scheduleType === 'duration' ? 'once' : scheduleType); setErrors({}); }}
                options={[{ value: 'alarm', label: '闹钟' }, { value: 'scheduled_notification', label: '提醒' }, { value: 'countdown', label: '倒计时' }]}
              />
            )}

            <div className="field">
              <label className="field-label" htmlFor="sc-title">标题</label>
              <input
                ref={titleRef}
                id="sc-title"
                className="input"
                aria-label="调度标题"
                aria-invalid={Boolean(errors.title)}
                aria-describedby={errors.title ? 'sc-title-err' : undefined}
                value={title}
                onBlur={() => { if (title.trim()) setErrors((p) => ({ ...p, title: '' })); }}
                onChange={(e) => { setTitle(e.target.value); if (errors.title && e.target.value.trim()) setErrors((p) => ({ ...p, title: '' })); }}
              />
              {errors.title && <span className="field-error" id="sc-title-err">{errors.title}</span>}
            </div>

            {kind !== 'countdown' ? (
              <div className="modal-inset">
                <CapsuleTabs<ScheduleType>
                  ariaLabel="触发方式"
                  size="sm"
                  value={scheduleType}
                  onChange={(v) => { setScheduleType(v); setErrors({}); }}
                  options={[{ value: 'once', label: '一次性' }, { value: 'cron', label: '重复周期' }]}
                />
                {scheduleType === 'once' ? (
                  <div className="field">
                    <label className="field-label" htmlFor="sc-fire">触发时间</label>
                    <input
                      ref={fireAtRef}
                      id="sc-fire"
                      className="input tabular-nums"
                      type="datetime-local"
                      aria-label="触发时间"
                      aria-invalid={Boolean(errors.fire_at)}
                      aria-describedby={errors.fire_at ? 'sc-fire-err' : undefined}
                      value={fireAt}
                      onChange={(e) => { setFireAt(e.target.value); if (errors.fire_at && e.target.value) setErrors((p) => ({ ...p, fire_at: '' })); }}
                    />
                    {errors.fire_at && <span id="sc-fire-err" className="field-error">{errors.fire_at}</span>}
                  </div>
                ) : (
                  <div className="cron-editor" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div className="preset-row">
                      {(['daily', 'weekdays', 'weekend', 'weekly', 'custom'] as Preset[]).map((p) => (
                        <button key={p} type="button" className={`preset-pill ${preset === p ? 'active' : ''}`}
                          onClick={() => { setPreset(p); if (p === 'custom') setCronExpr(effectiveCron); }}>
                          {({ daily: '每天', weekdays: '工作日', weekend: '周末', weekly: '每周', custom: '自定义 Cron' })[p]}
                        </button>
                      ))}
                    </div>
                    {preset !== 'custom' ? (
                      <>
                        <div className="form-grid-2">
                          <div className="field">
                            <label className="field-label" htmlFor="sc-hour">时</label>
                            <input id="sc-hour" className="input tabular-nums" type="number" min={0} max={23} value={hour} onChange={(e) => setHour(Number(e.target.value))} />
                          </div>
                          <div className="field">
                            <label className="field-label" htmlFor="sc-minute">分</label>
                            <input id="sc-minute" className="input tabular-nums" type="number" min={0} max={59} value={minute} onChange={(e) => setMinute(Number(e.target.value))} />
                          </div>
                        </div>
                        {preset === 'weekly' && (
                          <div className="field">
                            <span className="field-label">星期</span>
                            <div className="row gap-1" style={{ flexWrap: 'wrap' }}>
                              {WEEKDAYS.map((name, idx) => (
                                <button key={name} type="button" className={`weekday-btn ${days.includes(idx) ? 'active' : ''}`}
                                  aria-label={`星期${name}`} aria-pressed={days.includes(idx)}
                                  onClick={() => setDays((prev) => {
                                    if (prev.includes(idx)) return prev.length > 1 ? prev.filter((d) => d !== idx) : prev;
                                    return [...prev, idx].sort();
                                  })}>
                                  {name}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                        <div className="field-hint mono">{describeCron(effectiveCron)} · {effectiveCron}</div>
                      </>
                    ) : (
                      <div className="field">
                        <label className="field-label" htmlFor="sc-cron">5 字段 Cron</label>
                        <input
                          ref={cronRef}
                          id="sc-cron"
                          className="input mono"
                          aria-label="5 字段 Cron"
                          aria-invalid={Boolean(errors.cron_expr)}
                          aria-describedby={errors.cron_expr ? 'sc-cron-err' : undefined}
                          value={cronExpr}
                          onBlur={() => { if (isValidCron(cronExpr)) setErrors((p) => ({ ...p, cron_expr: '' })); }}
                          onChange={(e) => { setCronExpr(e.target.value); if (isValidCron(e.target.value)) setErrors((p) => ({ ...p, cron_expr: '' })); }}
                        />
                        {errors.cron_expr ? <span className="field-error" id="sc-cron-err">{errors.cron_expr}</span>
                          : <span className="field-hint">{describeCron(cronExpr)}</span>}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="modal-inset">
                <div className="form-grid-3">
                  {([['时', hours, setHours], ['分', minutes, setMinutes], ['秒', seconds, setSeconds]] as const).map(([label, val, setter], idx) => (
                    <div className="field" key={label}>
                      <label className="field-label" htmlFor={`cd-${label}`}>{label}</label>
                      <input ref={idx === 1 ? durationRef : undefined} id={`cd-${label}`} className="input tabular-nums" type="number" min={0} value={val}
                        aria-invalid={Boolean(errors.duration_sec)}
                        aria-describedby={errors.duration_sec ? 'sc-duration-err' : undefined}
                        onChange={(e) => { setter(Math.max(0, Number(e.target.value) || 0)); if (errors.duration_sec) setErrors((p) => ({ ...p, duration_sec: '' })); }} />
                    </div>
                  ))}
                  {errors.duration_sec && <span id="sc-duration-err" className="field-error" style={{ gridColumn: '1 / -1' }}>{errors.duration_sec}</span>}
                </div>
                {!editing && (
                  <label className="toggle-line">
                    <span>创建后立即开始</span>
                    <Switch.Root className="ui-switch" checked={autoStart} onCheckedChange={setAutoStart} aria-label="创建后立即开始">
                      <Switch.Thumb className="ui-switch-thumb" />
                    </Switch.Root>
                  </label>
                )}
              </div>
            )}

            <div className="field">
              <label className="field-label" htmlFor="sc-body">附注</label>
              <textarea id="sc-body" className="textarea" rows={2} value={body} onChange={(e) => setBody(e.target.value)} />
            </div>

            <div className="form-grid-2">
              {kind !== 'alarm' && (
                <div className="field">
                  <label className="field-label" htmlFor="sc-priority">优先级</label>
                  <select id="sc-priority" className="select" value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
                    <option value="silent">静默</option><option value="normal">普通</option><option value="critical">紧急</option>
                  </select>
                </div>
              )}
              <div className="field">
                <label className="field-label" htmlFor="sc-snooze">延后时长（分钟）</label>
                <input ref={snoozeRef} id="sc-snooze" className="input tabular-nums" type="number" min={1} max={1440} value={snoozeMinutes}
                  aria-invalid={Boolean(errors.snooze_minutes)}
                  aria-describedby={errors.snooze_minutes ? 'sc-snooze-err' : undefined}
                  onChange={(e) => { setSnoozeMinutes(Number(e.target.value) || 0); if (errors.snooze_minutes) setErrors((p) => ({ ...p, snooze_minutes: '' })); }} />
                {errors.snooze_minutes && <span id="sc-snooze-err" className="field-error">{errors.snooze_minutes}</span>}
              </div>
              <div className="field">
                <label className="field-label" htmlFor="sc-tz">IANA 时区</label>
                <input id="sc-tz" className="input mono" value={timezone} onChange={(e) => setTimezone(e.target.value)} />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="sc-sound">铃声配置</label>
                <input id="sc-sound" className="input" value={soundProfile} onChange={(e) => setSoundProfile(e.target.value)} />
              </div>
              <label className="toggle-line" style={{ alignSelf: 'end', minHeight: 36, padding: '0 12px', borderRadius: 'var(--ui-radius-ctrl)', background: 'var(--ui-surface-subtle)' }}>
                <span>震动</span>
                <Switch.Root className="ui-switch" checked={vibrate} onCheckedChange={setVibrate} aria-label="震动">
                  <Switch.Thumb className="ui-switch-thumb" />
                </Switch.Root>
              </label>
            </div>

            <div className="modal-actions">
              <Dialog.Close asChild><button type="button" className="btn btn-soft">取消</button></Dialog.Close>
              <button type="submit" className="btn btn-solid" disabled={busy}>
                {busy && <span className="spinner" aria-hidden="true" />}
                {editing ? '保存' : '创建'}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

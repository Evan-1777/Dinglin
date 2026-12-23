import { useEffect, useMemo, useState } from 'react';
import { Switch } from 'radix-ui';
import { AlarmClockPlus, BellOff, BellRing, Pause, Pencil, Play, Plus, RotateCcw, Timer, Trash2 } from 'lucide-react';
import type { DinglinSchedule, ScheduleKind } from '@/domain/models';
import { describeCron } from '@/domain/cron';
import { countdownRemainingSec, formatAbsolute, formatHms } from '@/domain/time';
import { appStore, useAppStore } from '@/state/appStore';
import { useToast } from '@/components/ui/ToastViewport';
import { CapsuleTabs } from '@/components/ui/CapsuleTabs';
import { IconActionButton } from '@/components/ui/IconActionButton';
import { MobileFab } from '@/components/ui/MobileFab';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState, SkeletonList } from '@/components/ui/StateViews';
import { ScheduleFormModal } from '@/views/schedules/ScheduleFormModal';

type Filter = 'all' | 'alarm' | 'scheduled_notification' | 'countdown';

const KIND_LABEL: Record<ScheduleKind, string> = {
  alarm: '闹钟', scheduled_notification: '提醒', countdown: '倒计时',
};

function cronDisplayTime(expr?: string): string | null {
  if (!expr) return null;
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) return null;
  const [min, hour] = parts;
  if (/^\d{1,2}$/.test(min) && /^\d{1,2}$/.test(hour)) {
    return `${hour.padStart(2, '0')}:${min.padStart(2, '0')}`;
  }
  return null;
}

export function SchedulesView() {
  const state = useAppStore();
  const { showToast } = useToast();
  const [filter, setFilter] = useState<Filter>('all');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<DinglinSchedule | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const items = useMemo(() => state.schedules.filter((s) => filter === 'all' || s.kind === filter), [state.schedules, filter]);
  // Prioritize a running countdown over paused ones when multiple countdowns exist.
  const focusCountdown = useMemo(() => {
    const candidates = state.schedules.filter((s) => s.kind === 'countdown' && (s.state === 'active' || s.state === 'paused'));
    return candidates.find((s) => s.state === 'active') ?? candidates[0] ?? null;
  }, [state.schedules]);

  const groups = useMemo(() => {
    const ringing = items.filter((s) => s.state === 'ringing');
    const enabled = items.filter((s) => s.state !== 'ringing' && s.enabled && s.state === 'active')
      .sort((a, b) => new Date(a.next_fire_at ?? a.fire_at ?? 0).getTime() - new Date(b.next_fire_at ?? b.fire_at ?? 0).getTime());
    const other = items.filter((s) => s.state !== 'ringing' && (!s.enabled || (s.state !== 'active')));
    return [
      { title: '响铃中', items: ringing },
      { title: '已启用', items: enabled },
      { title: '已暂停 / 已完成', items: other },
    ].filter((g) => g.items.length > 0);
  }, [items]);

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try { await fn(); if (ok) showToast(ok, 'success'); }
    catch (err) { showToast(err instanceof Error ? err.message : '操作失败', 'danger'); }
  };

  const countdownControls = (timer: DinglinSchedule, inline = false) => {
    const running = timer.state === 'active';
    const rem = timer.remaining_sec ?? 0;
    const resume = timer.state === 'paused' && rem > 0 && rem < (timer.duration_sec ?? 0);
    const action = running ? 'pause' : resume ? 'resume' : 'start';
    const label = running ? '暂停' : resume ? '继续' : '开始';
    const target = inline ? `倒计时 ${timer.title}` : '倒计时';
    return (
      <>
        <IconActionButton ariaLabel={label + target}
          onClick={() => void run(() => appStore.countdownAction(timer.id, action))}>
          {running ? <Pause size={16} strokeWidth={1.75} /> : <Play size={16} strokeWidth={1.75} />}
        </IconActionButton>
        <IconActionButton ariaLabel={`重置${target}`} onClick={() => void run(() => appStore.countdownAction(timer.id, 'reset'))}>
          <RotateCcw size={16} strokeWidth={1.75} />
        </IconActionButton>
      </>
    );
  };

  const remaining = focusCountdown ? countdownRemainingSec(focusCountdown, now) : 0;
  const total = focusCountdown?.duration_sec || 1;
  const progress = Math.min(100, Math.max(0, (1 - remaining / total) * 100));

  return (
    <div className="schedules-view">
      <div className="view-toolbar">
        <CapsuleTabs<Filter>
          ariaLabel="调度筛选"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: '全部', count: state.schedules.length },
            { value: 'alarm', label: '闹钟' },
            { value: 'scheduled_notification', label: '提醒' },
            { value: 'countdown', label: '倒计时' },
          ]}
        />
        <button type="button" className="btn btn-solid desktop-only" aria-label="新建调度"
          onClick={() => { setEditing(null); setFormOpen(true); }}>
          <Plus size={15} strokeWidth={2} />新建调度
        </button>
      </div>

      <div className="view-scroll">
        <div className="schedules-body">
          {focusCountdown && (
            <div className="countdown-focus" data-testid="countdown-focus">
              <div className="countdown-focus-layout">
                <div className="countdown-focus-meta">
                  <span className="countdown-focus-emblem" aria-hidden="true">
                    <Timer size={18} strokeWidth={1.75} />
                  </span>
                  <div className="grow min-w-0">
                    <div className="row gap-2" style={{ marginBottom: 8 }}>
                      <span className="countdown-focus-title truncate">{focusCountdown.title}</span>
                      <span className={`detail-tag ${focusCountdown.state === 'active' ? 'kind-countdown' : ''}`}>
                        {focusCountdown.state === 'active' ? '运行中' : '已暂停'}
                      </span>
                    </div>
                    <div className="countdown-focus-bar"><span style={{ width: `${progress}%` }} /></div>
                  </div>
                </div>
                <div className="countdown-focus-controls">
                  <div className="countdown-focus-time tabular-nums">{formatHms(remaining)}</div>
                  <div className="row gap-1">{countdownControls(focusCountdown)}</div>
                </div>
              </div>
            </div>
          )}

          {state.loading && state.schedules.length === 0 ? <SkeletonList rows={4} /> : groups.length === 0 ? (
            <EmptyState title="暂无调度" action={<button type="button" className="btn btn-soft" onClick={() => { setEditing(null); setFormOpen(true); }}>新建调度</button>} />
          ) : (
            <div className="schedule-groups">
              {groups.map((group) => (
                <section key={group.title} className="schedule-group">
                  <div className="section-title">{group.title}</div>
                  <ul className="schedule-list">
                    {group.items.map((sc) => {
                      const displayTime = sc.kind === 'countdown'
                        ? formatHms(countdownRemainingSec(sc, now))
                        : formatAbsolute(sc.next_fire_at ?? sc.fire_at).slice(11) || cronDisplayTime(sc.cron_expr) || '—';
                      const subtitle = sc.kind === 'countdown'
                        ? `${sc.state === 'active' ? '运行中' : sc.state === 'paused' ? '已暂停' : sc.state === 'completed' ? '已完成' : '已取消'} · 时长 ${formatHms(sc.duration_sec ?? 0)}`
                        : sc.cron_expr ? describeCron(sc.cron_expr) : formatAbsolute(sc.next_fire_at ?? sc.fire_at);
                      const disabledRow = sc.state !== 'ringing' && sc.kind !== 'countdown' && !sc.enabled;
                      const isPinned = sc.id === focusCountdown?.id;
                      return (
                        <li
                          key={sc.id}
                          className={`schedule-row ${disabledRow ? 'is-disabled' : ''} ${sc.state === 'ringing' ? 'is-ringing' : ''}`}
                          data-testid="schedule-row"
                        >
                          <div className="schedule-readout tabular-nums">{displayTime}</div>
                          <div className="schedule-info">
                            <div className="row gap-2 truncate">
                              <span className="schedule-title truncate">{sc.title}</span>
                              <span className={`detail-tag kind-${sc.kind}`}>{KIND_LABEL[sc.kind]}</span>
                              {isPinned && <span className="detail-tag">置顶</span>}
                              {sc.state === 'ringing' && <BellRing size={14} strokeWidth={1.75} style={{ color: 'var(--ui-status-danger-fg)' }} />}
                            </div>
                            <div className="field-hint truncate">{subtitle}</div>
                          </div>
                          <div className="schedule-actions">
                            {sc.state === 'ringing' ? (
                              <>
                                <IconActionButton ariaLabel={`延后 ${sc.title} ${sc.snooze_minutes} 分钟`}
                                  onClick={() => void run(() => appStore.snoozeSchedule(sc.id, sc.snooze_minutes))}>
                                  <AlarmClockPlus size={15} strokeWidth={1.75} />
                                </IconActionButton>
                                <IconActionButton ariaLabel={`停止闹钟 ${sc.title}`}
                                  onClick={() => void run(() => appStore.dismissSchedule(sc.id))}>
                                  <BellOff size={15} strokeWidth={1.75} />
                                </IconActionButton>
                              </>
                            ) : sc.kind === 'countdown' ? (
                              !isPinned && countdownControls(sc, true)
                            ) : (
                              <Switch.Root
                                className="ui-switch"
                                checked={sc.enabled}
                                aria-label={`启用 ${sc.title}`}
                                onCheckedChange={(checked) => void run(() => appStore.toggleSchedule(sc.id, checked))}
                              >
                                <Switch.Thumb className="ui-switch-thumb" />
                              </Switch.Root>
                            )}
                            <IconActionButton ariaLabel="编辑调度" onClick={() => { setEditing(sc); setFormOpen(true); }}>
                              <Pencil size={15} strokeWidth={1.75} />
                            </IconActionButton>
                            <IconActionButton ariaLabel="删除调度" className="danger" onClick={() => setDeleteId(sc.id)}>
                              <Trash2 size={15} strokeWidth={1.75} />
                            </IconActionButton>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </div>
      </div>

      <MobileFab ariaLabel="新建调度" onClick={() => { setEditing(null); setFormOpen(true); }} />
      <ScheduleFormModal open={formOpen} onOpenChange={setFormOpen} editing={editing} />
      <ConfirmDialog
        open={deleteId !== null}
        onOpenChange={(open) => { if (!open) setDeleteId(null); }}
        title="删除调度"
        description="该调度将被移除，不会再触发。"
        confirmLabel="删除调度"
        onConfirm={() => { const id = deleteId; setDeleteId(null); if (id) void run(() => appStore.deleteSchedule(id), '已删除调度'); }}
      />
    </div>
  );
}

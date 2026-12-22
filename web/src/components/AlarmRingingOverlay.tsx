import { useEffect, useRef, useState } from 'react';
import { Theme } from '@radix-ui/themes';
import { BellRing } from 'lucide-react';
import type { DinglinSchedule } from '@/domain/models';
import { appStore } from '@/state/appStore';
import { useToast } from '@/components/ui/ToastViewport';

export function AlarmRingingOverlay({ alarm }: { alarm: DinglinSchedule }) {
  const { showToast } = useToast();
  const [now, setNow] = useState(() => new Date());
  const stopRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    stopRef.current?.focus();
    return () => clearInterval(t);
  }, []);

  const pad = (n: number) => String(n).padStart(2, '0');
  const clock = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;

  const act = async (fn: () => Promise<unknown>) => {
    try { await fn(); }
    catch (err) { showToast(err instanceof Error ? err.message : '操作失败', 'danger'); }
  };

  return (
    <div
      className="alarm-overlay dark"
      data-theme="mono"
      data-appearance="dark"
      role="dialog"
      aria-modal="true"
      aria-label="闹钟响铃"
      style={{ zIndex: 'var(--ui-z-index-modal)' }}
    >
      <Theme appearance="dark" grayColor="slate" accentColor="gray" radius="medium" scaling="100%" panelBackground="solid">
        <div className="alarm-inner">
          <div className="alarm-pulse" aria-hidden="true"><BellRing size={28} strokeWidth={1.75} /></div>
          <div className="alarm-clock tabular-nums">{clock}</div>
          <h2 className="alarm-title">{alarm.title}</h2>
          {alarm.body && <p className="alarm-body">{alarm.body}</p>}
          <div className="alarm-actions">
            <button ref={stopRef} type="button" className="btn btn-solid" onClick={() => void act(() => appStore.dismissSchedule(alarm.id))}>
              停止闹钟
            </button>
            <button type="button" className="btn btn-outline" onClick={() => void act(() => appStore.snoozeSchedule(alarm.id, alarm.snooze_minutes))}>
              延后 {alarm.snooze_minutes} 分钟
            </button>
          </div>
        </div>
      </Theme>
    </div>
  );
}

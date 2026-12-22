import { useEffect, useRef, useState } from 'react';
import { Switch } from 'radix-ui';
import { RefreshCw, Volume2 } from 'lucide-react';
import type { DinglinSettings, ThemePreference } from '@/domain/models';
import { hhmmSchema } from '@/domain/validation';
import { appStore, useAppStore } from '@/state/appStore';
import { useThemePreference } from '@/theme/ThemeProvider';
import { notificationPermission, requestNotificationPermission, AudioRinger } from '@/services/webPlatform';
import { CapsuleTabs } from '@/components/ui/CapsuleTabs';
import { PrecisionSlider } from '@/components/ui/PrecisionSlider';
import { IconActionButton } from '@/components/ui/IconActionButton';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useToast } from '@/components/ui/ToastViewport';

export function SettingsView() {
  const state = useAppStore();
  const { preference, setPreference } = useThemePreference();
  const { showToast } = useToast();
  const [draft, setDraft] = useState<DinglinSettings>(state.settings);
  const [dndErrors, setDndErrors] = useState<{ dnd_start?: string; dnd_end?: string }>({});
  const [permission, setPermission] = useState(() => notificationPermission());
  const [saved, setSaved] = useState(false);
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const ringerRef = useRef<AudioRinger | null>(null);

  useEffect(() => { setDraft(state.settings); }, [state.settings]);

  useEffect(() => {
    if (JSON.stringify(draft) === JSON.stringify(state.settings)) return;
    if (draft.dnd_enabled && (dndErrors.dnd_start || dndErrors.dnd_end)) return;
    const timer = window.setTimeout(async () => {
      const patch: Partial<DinglinSettings> = {};
      (Object.keys(draft) as (keyof DinglinSettings)[]).forEach((k) => {
        if (draft[k] !== state.settings[k]) (patch as Record<string, unknown>)[k] = draft[k];
      });
      if (!Object.keys(patch).length) return;
      try {
        const updated = await appStore.saveSettingsDelta(patch);
        setDraft(updated);
        setSaved(true);
        window.setTimeout(() => setSaved(false), 1800);
      } catch (err) {
        showToast(err instanceof Error ? err.message : '保存失败', 'danger');
      }
    }, 500);
    return () => window.clearTimeout(timer);
  }, [draft, state.settings, dndErrors, showToast]);

  const updateDndTime = (key: 'dnd_start' | 'dnd_end', value: string) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    if (hhmmSchema.safeParse(value).success) setDndErrors((p) => ({ ...p, [key]: undefined }));
    else setDndErrors((p) => ({ ...p, [key]: '格式 HH:MM' }));
  };

  const enableNotifications = async () => {
    const granted = await requestNotificationPermission();
    setPermission(notificationPermission());
    if (!granted) showToast('浏览器未授予通知权限', 'danger');
  };

  const testSound = () => {
    if (!ringerRef.current) ringerRef.current = new AudioRinger();
    if (!ringerRef.current.playTone('normal')) showToast('音频播放受浏览器限制', 'danger');
  };

  const permissionLabel = permission === 'granted' ? '已授权' : permission === 'denied' ? '已拒绝' : permission === 'unsupported' ? '当前浏览器不支持' : '未授权';

  return (
    <div className="settings-view view-scroll">
      <div className="settings-column">
        <section className="settings-group">
          <h2 className="section-title">网关连接</h2>
          <div className="settings-line">
            <div className="grow min-w-0">
              <div className="mono truncate">{state.serverUrl}</div>
              <div className="row gap-2 field-hint" style={{ marginTop: 4 }}>
                <span className={`status-dot ${state.connectionStatus}`} aria-hidden="true" />
                <span>{state.connectionStatus === 'connected' ? '实时推送已连接' : state.connectionStatus === 'disconnected' ? '未连接' : '重连中'}</span>
                {state.deviceId && <span className="mono truncate">设备 {state.deviceId.slice(0, 8)}</span>}
              </div>
            </div>
            <IconActionButton ariaLabel="立即同步" onClick={() => void appStore.syncNow().then(() => showToast('已同步', 'success')).catch(() => showToast('同步失败', 'danger'))}>
              <RefreshCw size={15} strokeWidth={1.75} />
            </IconActionButton>
            <button type="button" className="btn btn-soft btn-sm" onClick={() => setDisconnectOpen(true)}>切换 / 断开网关</button>
          </div>
        </section>

        <section className="settings-group">
          <h2 className="section-title">外观</h2>
          <CapsuleTabs<ThemePreference>
            ariaLabel="外观模式"
            value={preference}
            onChange={setPreference}
            options={[{ value: 'system', label: '跟随系统' }, { value: 'light', label: '浅色' }, { value: 'dark', label: '深色' }]}
          />
        </section>

        <section className="settings-group">
          <h2 className="section-title">浏览器提醒</h2>
          <div className="settings-line">
            <span>桌面通知 · {permissionLabel}</span>
            <div className="row gap-2">
              {permission === 'default' && <button type="button" className="btn btn-soft btn-sm" onClick={() => void enableNotifications()}>开启桌面通知</button>}
              <button type="button" className="btn btn-soft btn-sm" onClick={testSound}><Volume2 size={14} strokeWidth={1.75} />测试提示音</button>
            </div>
          </div>
        </section>

        <section className="settings-group">
          <h2 className="section-title">免打扰时段</h2>
          <div className="settings-line">
            <label className="toggle-line grow" style={{ padding: 0 }}>
              <span>启用免打扰</span>
              <Switch.Root className="ui-switch" checked={draft.dnd_enabled} aria-label="启用免打扰"
                onCheckedChange={(v) => setDraft((p) => ({ ...p, dnd_enabled: v }))}>
                <Switch.Thumb className="ui-switch-thumb" />
              </Switch.Root>
            </label>
          </div>
          {draft.dnd_enabled && (
            <div className="settings-line">
              <div className="field" style={{ width: 110 }}>
                <label className="field-label" htmlFor="dnd-start">开始</label>
                <input id="dnd-start" className="input mono tabular-nums" aria-label="免打扰开始时间" value={draft.dnd_start}
                  aria-invalid={Boolean(dndErrors.dnd_start)}
                  onChange={(e) => updateDndTime('dnd_start', e.target.value)} />
                {dndErrors.dnd_start && <span className="field-error">{dndErrors.dnd_start}</span>}
              </div>
              <span className="muted">—</span>
              <div className="field" style={{ width: 110 }}>
                <label className="field-label" htmlFor="dnd-end">结束</label>
                <input id="dnd-end" className="input mono tabular-nums" aria-label="免打扰结束时间" value={draft.dnd_end}
                  aria-invalid={Boolean(dndErrors.dnd_end)}
                  onChange={(e) => updateDndTime('dnd_end', e.target.value)} />
                {dndErrors.dnd_end && <span className="field-error">{dndErrors.dnd_end}</span>}
              </div>
            </div>
          )}
        </section>

        <section className="settings-group">
          <div className="row gap-2">
            <h2 className="section-title">调度与留存</h2>
            <div className="grow" />
            {saved && <span className="saved-indicator" role="status">已保存</span>}
          </div>
          <PrecisionSlider
            label="默认延后时长"
            value={draft.default_snooze_minutes}
            defaultValue={10}
            min={1}
            max={60}
            inputMin={1}
            inputMax={1440}
            unit=" 分钟"
            onChange={(v) => setDraft((p) => ({ ...p, default_snooze_minutes: v }))}
          />
          <PrecisionSlider
            label="历史保留天数"
            value={draft.retention_days}
            defaultValue={30}
            min={1}
            max={365}
            inputMin={1}
            inputMax={3650}
            unit=" 天"
            onChange={(v) => setDraft((p) => ({ ...p, retention_days: v }))}
          />
        </section>
      </div>

      <ConfirmDialog
        open={disconnectOpen}
        onOpenChange={setDisconnectOpen}
        title="切换 / 断开网关"
        description="本地凭据将与当前网关断开，需要重新连接。"
        confirmLabel="断开网关"
        onConfirm={() => { appStore.disconnect(); setDisconnectOpen(false); }}
      />
    </div>
  );
}


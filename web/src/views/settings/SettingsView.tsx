import { useRef, useState } from 'react';
import { Switch } from 'radix-ui';
import { RefreshCw, Volume2 } from 'lucide-react';
import type { ThemePreference } from '@/domain/models';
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
  const [invalidTimes, setInvalidTimes] = useState<{ dnd_start?: string; dnd_end?: string }>({});
  const draft = { ...state.settings, ...state.savingSettings, ...state.pendingSettings };
  const [permission, setPermission] = useState(() => notificationPermission());
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const ringerRef = useRef<AudioRinger | null>(null);

  const updateDndTime = (key: 'dnd_start' | 'dnd_end', value: string) => {
    const valid = hhmmSchema.safeParse(value).success;
    setInvalidTimes((prev) => ({ ...prev, [key]: valid ? undefined : value }));
    if (valid) appStore.editSettings({ [key]: value });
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

  const permissionLabel = permission === 'granted' ? '已授权' : permission === 'denied' ? '已拒绝' : permission === 'unsupported' ? '不支持' : '未授权';

  return (
    <div className="settings-view view-scroll">
      <div className="settings-column">
        <section className="settings-group">
          <div className="settings-group-head">
            <h2 className="section-title">网关连接</h2>
          </div>
          <div className="settings-card">
            <div className="settings-item">
              <div className="grow min-w-0">
                <div className="mono truncate settings-item-label">{state.serverUrl}</div>
                <div className="row gap-2 field-hint" style={{ marginTop: 4 }}>
                  <span className={`status-dot ${state.connectionStatus}`} aria-hidden="true" />
                  <span>{state.connectionStatus === 'connected' ? '实时推送已连接' : state.connectionStatus === 'disconnected' ? '未连接' : '重连中'}</span>
                  {state.deviceId && <span className="mono truncate">设备 {state.deviceId.slice(0, 8)}</span>}
                </div>
              </div>
              <div className="row gap-1">
                <IconActionButton ariaLabel="立即同步" onClick={() => void appStore.syncNow().then(() => showToast('已同步', 'success')).catch(() => showToast('同步失败', 'danger'))}>
                  <RefreshCw size={15} strokeWidth={1.75} />
                </IconActionButton>
                <button type="button" className="btn btn-danger-ghost btn-sm" onClick={() => setDisconnectOpen(true)}>切换 / 断开网关</button>
              </div>
            </div>
          </div>
        </section>

        <section className="settings-group">
          <div className="settings-group-head">
            <h2 className="section-title">外观与提醒</h2>
          </div>
          <div className="settings-card">
            <div className="settings-item">
              <span className="settings-item-label">外观模式</span>
              <CapsuleTabs<ThemePreference>
                ariaLabel="外观模式"
                size="sm"
                value={preference}
                onChange={setPreference}
                options={[{ value: 'system', label: '跟随系统' }, { value: 'light', label: '浅色' }, { value: 'dark', label: '深色' }]}
              />
            </div>
            <div className="settings-item">
              <div className="row gap-2">
                <span className="settings-item-label">桌面通知</span>
                <span className={`detail-tag ${permission === 'granted' ? 'status-acked' : ''}`}>{permissionLabel}</span>
              </div>
              <div className="row gap-2">
                {permission === 'default' && (
                  <button type="button" className="btn btn-soft btn-sm" onClick={() => void enableNotifications()}>开启桌面通知</button>
                )}
                <button type="button" className="btn btn-outline btn-sm" onClick={testSound}>
                  <Volume2 size={14} strokeWidth={1.75} />测试提示音
                </button>
              </div>
            </div>
          </div>
        </section>

        <section className="settings-group">
          <div className="settings-group-head">
            <h2 className="section-title">免打扰时段</h2>
          </div>
          <div className="settings-card">
            <label className="settings-item" style={{ cursor: 'pointer' }}>
              <span className="settings-item-label">启用免打扰</span>
              <Switch.Root className="ui-switch" checked={draft.dnd_enabled} aria-label="启用免打扰"
                onCheckedChange={(v) => appStore.editSettings({ dnd_enabled: v })}>
                <Switch.Thumb className="ui-switch-thumb" />
              </Switch.Root>
            </label>
            {draft.dnd_enabled && (
              <div className="settings-item-stack">
                <div className="row gap-3" style={{ alignItems: 'flex-start', flexWrap: 'wrap' }}>
                  <div className="field" style={{ width: 136 }}>
                    <label className="field-label" htmlFor="dnd-start">开始</label>
                    <input
                      id="dnd-start"
                      className="input mono tabular-nums"
                      aria-label="免打扰开始时间"
                      value={invalidTimes.dnd_start ?? draft.dnd_start}
                      aria-invalid={invalidTimes.dnd_start !== undefined}
                      aria-describedby={invalidTimes.dnd_start !== undefined ? 'dnd-start-err' : undefined}
                      onChange={(e) => updateDndTime('dnd_start', e.target.value)}
                    />
                    {invalidTimes.dnd_start !== undefined && (
                      <span id="dnd-start-err" className="field-error">格式 HH:MM，保留 {draft.dnd_start}</span>
                    )}
                  </div>
                  <span className="muted" style={{ marginTop: 28 }}>—</span>
                  <div className="field" style={{ width: 136 }}>
                    <label className="field-label" htmlFor="dnd-end">结束</label>
                    <input
                      id="dnd-end"
                      className="input mono tabular-nums"
                      aria-label="免打扰结束时间"
                      value={invalidTimes.dnd_end ?? draft.dnd_end}
                      aria-invalid={invalidTimes.dnd_end !== undefined}
                      aria-describedby={invalidTimes.dnd_end !== undefined ? 'dnd-end-err' : undefined}
                      onChange={(e) => updateDndTime('dnd_end', e.target.value)}
                    />
                    {invalidTimes.dnd_end !== undefined && (
                      <span id="dnd-end-err" className="field-error">格式 HH:MM，保留 {draft.dnd_end}</span>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        <section className="settings-group">
          <div className="settings-group-head">
            <h2 className="section-title">调度与留存</h2>
            {state.settingsSaved && <span className="saved-indicator" role="status">已保存</span>}
          </div>
          <div className="settings-card">
            <div className="settings-item-stack">
              <PrecisionSlider
                label="默认延后时长"
                value={draft.default_snooze_minutes}
                defaultValue={10}
                min={1}
                max={60}
                inputMin={1}
                inputMax={1440}
                unit=" 分钟"
                onChange={(v) => appStore.editSettings({ default_snooze_minutes: v })}
              />
            </div>
            <div className="settings-item-stack">
              <PrecisionSlider
                label="历史保留天数"
                value={draft.retention_days}
                defaultValue={30}
                min={1}
                max={365}
                inputMin={1}
                inputMax={3650}
                unit=" 天"
                onChange={(v) => appStore.editSettings({ retention_days: v })}
              />
            </div>
          </div>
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

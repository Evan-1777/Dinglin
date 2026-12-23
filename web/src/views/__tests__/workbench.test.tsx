import { ReactElement } from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { ToastViewport } from '@/components/ui/ToastViewport';
import { AppShell } from '@/components/layout/AppShell';
import { AlarmRingingOverlay } from '@/components/AlarmRingingOverlay';
import { InboxView } from '@/views/inbox/InboxView';
import { SchedulesView } from '@/views/schedules/SchedulesView';
import { IntegrationsView } from '@/views/integrations/IntegrationsView';
import { SettingsView } from '@/views/settings/SettingsView';
import { appStore, type AppState } from '@/state/appStore';
import type { DinglinNotification, DinglinSchedule, DinglinSource } from '@/domain/models';

const baseState: AppState = {
  serverUrl: 'http://127.0.0.1:8080', token: 'key', deviceId: '', connected: true,
  connectionStatus: 'connected', view: 'inbox', loading: false, error: null,
  notifications: [], schedules: [], sources: [], devices: [],
  settings: { dnd_enabled: false, dnd_start: '23:00', dnd_end: '07:00', default_snooze_minutes: 720, retention_days: 500 },
  channels: { feishu_enabled: false }, receiptsByNotification: {},
  selectedNotificationId: null, selectedSourceId: null, ringingAlarm: null,
  sidebarCollapsed: false, lastSeq: 0,
};

function notif(id: string, overrides: Partial<DinglinNotification> = {}): DinglinNotification {
  return {
    id, seq: 1, priority: 'normal', title: `通知 ${id}`, body: '正文内容',
    status: 'unread', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

const sampleSchedule: DinglinSchedule = {
  id: 'sc1', seq: 1, kind: 'alarm', title: '晨间闹钟', priority: 'critical', schedule_type: 'cron',
  cron_expr: '0 7 * * 1-5', timezone: 'UTC', state: 'active', snooze_minutes: 10, vibrate: true,
  enabled: true, version: 1, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
};

const sampleSource: DinglinSource = {
  id: 'src1', slug: 'ci', name: 'CI 构建', kind: 'webhook', color: '#14161A',
  token_prefix: 'src_abc', callback_url: '', enabled: true,
  created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
};

function renderView(ui: ReactElement, override: Partial<AppState> = {}) {
  const spy = vi.spyOn(appStore, 'getState').mockReturnValue({ ...baseState, ...override });
  const utils = render(
    <ThemeProvider preference="light">
      <ToastViewport>{ui}</ToastViewport>
    </ThemeProvider>,
  );
  return { ...utils, spy };
}

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('Workbench interactions', () => {
  it('inbox marks read on click, supports bulk selection and delete confirmation', async () => {
    const user = userEvent.setup();
    const markRead = vi.spyOn(appStore, 'markNotificationRead').mockResolvedValue(1 as any);
    const batch = vi.spyOn(appStore, 'batchNotifications').mockResolvedValue(1 as any);
    const deleteSpy = vi.spyOn(appStore, 'deleteNotification').mockResolvedValue(undefined as any);
    renderView(<AppShell><InboxView /></AppShell>, {
      notifications: [notif('n1', { title: '构建成功' }), notif('n2', { title: '部署完成', status: 'read' })],
    });
    await user.click(screen.getByText('构建成功'));
    expect(markRead).toHaveBeenCalledWith('n1', true);

    await user.click(screen.getAllByRole('button', { name: '删除通知' })[0]);
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: '删除通知' }));
    expect(deleteSpy).toHaveBeenCalledWith('n1');

    await user.click(screen.getByRole('button', { name: '多选模式' }));
    await user.click(screen.getByRole('checkbox', { name: '选择 构建成功' }));
    await user.click(screen.getByRole('checkbox', { name: '选择 部署完成' }));
    const bulkBar = screen.getByRole('toolbar', { name: '批量操作' });
    await user.click(within(bulkBar).getByRole('button', { name: /标为已读/ }));
    expect(batch).toHaveBeenCalledWith('read', ['n1', 'n2']);

    await waitFor(() => expect(screen.queryByRole('toolbar', { name: '批量操作' })).not.toBeInTheDocument());
    await user.click(screen.getByRole('checkbox', { name: '选择 构建成功' }));
    await user.click(within(screen.getByRole('toolbar', { name: '批量操作' })).getByRole('button', { name: /删除/ }));
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: '删除通知' }));
    expect(batch).toHaveBeenCalledWith('delete', ['n1']);
  });

  it('schedule form blocks invalid submission and creates valid schedule', async () => {
    const user = userEvent.setup();
    const create = vi.spyOn(appStore, 'createSchedule').mockResolvedValue(sampleSchedule);
    renderView(<AppShell><SchedulesView /></AppShell>);
    await user.click(screen.getAllByRole('button', { name: '新建调度' })[0]);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '创建' }));
    expect(await within(screen.getByRole('dialog')).findByText('请输入标题')).toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: '调度标题' }), '晨间闹钟');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '创建' }));
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0]).toMatchObject({ title: '晨间闹钟', kind: 'alarm', priority: 'critical' });
  });

  it('integrations renders feishu conditionally, edits callback_url and generates pairing code', async () => {
    const user = userEvent.setup();
    const testFeishu = vi.spyOn(appStore, 'testFeishu').mockResolvedValue({ ok: true, channel: 'feishu' });
    const updateSource = vi.spyOn(appStore, 'updateSource').mockResolvedValue(sampleSource);
    const pairing = vi.spyOn(appStore, 'createPairingCode').mockResolvedValue({
      code: '482910', expires_at: new Date(Date.now() + 300000).toISOString(), ttl_sec: 300,
    });
    renderView(<AppShell><IntegrationsView /></AppShell>, {
      channels: { feishu_enabled: true }, sources: [sampleSource],
    });
    expect(screen.getByText('飞书 Webhook 旁路已启用')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '测试飞书推送' }));
    expect(testFeishu).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: '编辑 CI 构建' }));
    const cb = screen.getByRole('textbox', { name: '默认回执回调地址' });
    await user.clear(cb);
    await user.type(cb, 'https://example.com/cb');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '保存' }));
    expect(updateSource).toHaveBeenCalledWith('src1', expect.objectContaining({ callback_url: 'https://example.com/cb' }));

    await user.click(screen.getAllByRole('button', { name: '生成配对码' })[0]);
    expect(pairing).toHaveBeenCalled();
    expect(await screen.findByText('482 910')).toBeInTheDocument();
  });

  it('settings preserves above-slider-max values and sends only changed fields', async () => {
    const user = userEvent.setup();
    const save = vi.spyOn(appStore, 'saveSettingsDelta').mockResolvedValue({ ...baseState.settings });
    renderView(<AppShell><SettingsView /></AppShell>);
    expect(screen.getByRole('button', { name: /默认延后时长读数 720/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /历史保留天数读数 500/ })).toBeInTheDocument();
    await user.click(screen.getByLabelText('启用免打扰'));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ dnd_enabled: true }), { timeout: 2500 });
  });

  it('alarm overlay declares local dark attributes under global light and stops alarm', async () => {
    const user = userEvent.setup();
    const dismiss = vi.spyOn(appStore, 'dismissSchedule').mockResolvedValue(sampleSchedule);
    renderView(<AlarmRingingOverlay alarm={sampleSchedule} />);
    const overlay = screen.getByRole('dialog', { name: '晨间闹钟' });
    expect(overlay).toHaveAttribute('data-theme', 'mono');
    expect(overlay).toHaveAttribute('data-appearance', 'dark');
    expect(overlay).toHaveClass('dark');
    expect(document.documentElement).not.toHaveClass('dark');
    await user.click(screen.getByRole('button', { name: '停止闹钟' }));
    expect(dismiss).toHaveBeenCalledWith('sc1');
  });

  it('inbox opens snooze menu and confirms mark-all-read & clear-read with scope', async () => {
    const user = userEvent.setup();
    const submitReceipt = vi.spyOn(appStore, 'submitReceipt').mockResolvedValue({
      receipt: { id: 'r1', notification_id: 'n1', action_id: 'snooze', created_at: '2026-01-01T00:00:00Z' },
      notification: notif('n1', { status: 'snoozed' }),
    });
    const markAll = vi.spyOn(appStore, 'markAllRead').mockResolvedValue(1);
    const clearRead = vi.spyOn(appStore, 'clearRead').mockResolvedValue(1);
    renderView(<AppShell><InboxView /></AppShell>, {
      selectedNotificationId: 'n1',
      selectedSourceId: 'src1',
      sources: [sampleSource],
      notifications: [
        notif('n1', { source_id: 'src1', status: 'unread', title: '未读一' }),
        notif('n2', { source_id: 'src1', status: 'read', title: '已读一' }),
        notif('n3', { source_id: 'src1', status: 'snoozed', title: '延后一' }),
      ],
    });
    await user.click(screen.getByRole('button', { name: '延后通知' }));
    await user.click(await screen.findByRole('menuitem', { name: '15 分钟' }));
    expect(submitReceipt).toHaveBeenCalledWith('n1', 'snooze', 15);

    await user.click(screen.getByRole('button', { name: '更多操作' }));
    await user.click(await screen.findByRole('menuitem', { name: '全部标为已读' }));
    const readAllDlg = await screen.findByRole('alertdialog');
    expect(readAllDlg).toHaveTextContent('来源「CI 构建」的 1 条未读通知');
    await user.click(within(readAllDlg).getByRole('button', { name: '全部标为已读' }));
    expect(markAll).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: '更多操作' }));
    await user.click(await screen.findByRole('menuitem', { name: '清空已读' }));
    const clearDlg = await screen.findByRole('alertdialog');
    expect(clearDlg).toHaveTextContent('1 条已读通知');
    expect(clearDlg).toHaveTextContent('未读、延后中与已回执通知不会被删除');
    await user.click(within(clearDlg).getByRole('button', { name: '清空已读' }));
    expect(clearRead).toHaveBeenCalledTimes(1);
  });

  it('settings invalid DND time retains original value with accessible error', async () => {
    const user = userEvent.setup();
    renderView(<AppShell><SettingsView /></AppShell>, {
      settings: { ...baseState.settings, dnd_enabled: true },
    });
    const startInput = screen.getByRole('textbox', { name: '免打扰开始时间' });
    await user.clear(startInput);
    await user.type(startInput, '25:99');
    expect(startInput).toHaveAttribute('aria-invalid', 'true');
    const errId = startInput.getAttribute('aria-describedby');
    expect(errId).toBeTruthy();
    expect(document.getElementById(errId!)).toHaveTextContent('保留 23:00');
  });

  it('schedules prioritizes active countdown, supports paused countdown lifecycle and locks kind on edit', async () => {
    const user = userEvent.setup();
    const actionSpy = vi.spyOn(appStore, 'countdownAction').mockResolvedValue(sampleSchedule);
    const pausedFresh: DinglinSchedule = {
      id: 'cd-paused', seq: 2, kind: 'countdown', title: '泡茶计时', priority: 'normal',
      schedule_type: 'duration', duration_sec: 120, remaining_sec: 120, timezone: 'UTC',
      state: 'paused', snooze_minutes: 10, vibrate: true, enabled: false, version: 1,
      created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    };
    const running: DinglinSchedule = {
      id: 'cd-run', seq: 3, kind: 'countdown', title: '专注番茄', priority: 'normal',
      schedule_type: 'duration', duration_sec: 600, remaining_sec: 300,
      target_at: new Date(Date.now() + 300_000).toISOString(), timezone: 'UTC',
      state: 'active', snooze_minutes: 10, vibrate: true, enabled: true, version: 1,
      created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    };
    renderView(<AppShell><SchedulesView /></AppShell>, { schedules: [pausedFresh, running] });
    // Focus card must select the running countdown instead of the earlier paused one.
    expect(screen.getByTestId('countdown-focus')).toHaveTextContent('专注番茄');
    expect(screen.getByTestId('countdown-focus')).toHaveTextContent('运行中');

    await user.click(screen.getByRole('button', { name: '开始倒计时 泡茶计时' }));
    expect(actionSpy).toHaveBeenCalledWith('cd-paused', 'start');
    await user.click(within(screen.getByTestId('countdown-focus')).getByRole('button', { name: '暂停倒计时' }));
    expect(actionSpy).toHaveBeenCalledWith('cd-run', 'pause');

    // Editing a schedule must lock kind instead of rendering switchable kind tabs.
    await user.click(screen.getAllByRole('button', { name: '编辑调度' })[0]);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByRole('tablist', { name: '调度类型' })).not.toBeInTheDocument();
  });

  it('integrations validates empty device rename and keeps pairing regenerate reachable', async () => {
    const user = userEvent.setup();
    const pairing = vi.spyOn(appStore, 'createPairingCode').mockResolvedValue({
      code: '123456', expires_at: new Date(Date.now() + 300_000).toISOString(), ttl_sec: 300,
    });
    renderView(<AppShell><IntegrationsView /></AppShell>, {
      devices: [{
        id: 'd1', name: 'MacBook', platform: 'web', has_gms: false, push_mode: 'web',
        online: true, created_at: '2026-01-01T00:00:00Z',
      }],
    });
    await user.click(screen.getByRole('button', { name: '重命名 MacBook' }));
    const dlg = screen.getByRole('dialog');
    const nameInput = within(dlg).getByRole('textbox', { name: '设备名称' });
    await user.clear(nameInput);
    await user.click(within(dlg).getByRole('button', { name: '保存' }));
    expect(within(dlg).getByText('请输入设备名称')).toBeInTheDocument();
    await user.click(within(dlg).getByRole('button', { name: '关闭' }));

    await user.click(screen.getAllByRole('button', { name: '生成配对码' })[0]);
    expect(await screen.findByText('123 456')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '重新生成' }));
    expect(pairing).toHaveBeenCalledTimes(2);
  });

  it('device rename keeps modal open when API fails and alarm overlay stays clickable above open modal', async () => {
    const user = userEvent.setup();
    vi.spyOn(appStore, 'updateDevice').mockRejectedValueOnce(new Error('网络错误'));
    const dismiss = vi.spyOn(appStore, 'dismissSchedule').mockResolvedValue(sampleSchedule);
    const { rerender } = renderView(<AppShell><IntegrationsView /></AppShell>, {
      devices: [{
        id: 'd1', name: 'MacBook', platform: 'web', has_gms: false, push_mode: 'web',
        online: true, created_at: '2026-01-01T00:00:00Z',
      }],
    });
    await user.click(screen.getByRole('button', { name: '重命名 MacBook' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '保存' }));
    expect(await screen.findByText('网络错误')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: '重命名设备' })).toBeInTheDocument();

    // Alarm ringing while a modal is open must remain focusable and clickable on top.
    rerender(
      <ThemeProvider preference="light">
        <ToastViewport>
          <AppShell><IntegrationsView /></AppShell>
          <AlarmRingingOverlay alarm={sampleSchedule} />
        </ToastViewport>
      </ThemeProvider>,
    );
    const stopBtn = await screen.findByRole('button', { name: '停止闹钟' });
    expect(stopBtn).toHaveFocus();
    await user.click(stopBtn);
    expect(dismiss).toHaveBeenCalledWith('sc1');
  });
});

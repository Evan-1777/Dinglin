import { useEffect } from 'react';
import { appStore, useAppStore } from '@/state/appStore';
import { onVisibilityForeground } from '@/services/webPlatform';
import { useToast } from '@/components/ui/ToastViewport';
import { AppShell } from '@/components/layout/AppShell';
import { ConnectScreen } from '@/components/layout/ConnectScreen';
import { AlarmRingingOverlay } from '@/components/AlarmRingingOverlay';
import { InboxView } from '@/views/inbox/InboxView';
import { SchedulesView } from '@/views/schedules/SchedulesView';
import { IntegrationsView } from '@/views/integrations/IntegrationsView';
import { SettingsView } from '@/views/settings/SettingsView';

export function App() {
  const state = useAppStore();
  const { showToast } = useToast();

  useEffect(() => {
    appStore.onNotice = (message, tone) => showToast(message, tone);
    void appStore.restoreSession().catch(() => {});
    const off = onVisibilityForeground(() => {
      if (appStore.getState().connected) void appStore.syncNow().catch(() => {});
    });
    return () => { off(); appStore.onNotice = undefined; };
  }, [showToast]);

  const currentView = (() => {
    switch (state.view) {
      case 'schedules': return <SchedulesView />;
      case 'integrations': return <IntegrationsView />;
      case 'settings': return <SettingsView />;
      default: return <InboxView />;
    }
  })();

  return (
    <>
      {state.connected ? <AppShell>{currentView}</AppShell> : <ConnectScreen />}
      {state.ringingAlarm && <AlarmRingingOverlay alarm={state.ringingAlarm} />}
    </>
  );
}

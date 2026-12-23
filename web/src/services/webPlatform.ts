import type { DinglinSettings, Priority } from '@/domain/models';
import { isWithinDnd } from '@/domain/time';

export function notificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof Notification === 'undefined') return 'unsupported';
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (typeof Notification === 'undefined') return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  try { return (await Notification.requestPermission()) === 'granted'; } catch { return false; }
}

export function showDesktopNotification(
  title: string,
  body: string,
  priority: Priority,
  settings?: DinglinSettings,
): boolean {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return false;
  if (priority === 'silent' || (settings && isWithinDnd(settings))) return false;
  try {
    new Notification(title, { body, silent: priority !== 'critical' });
    return true;
  } catch {
    return false;
  }
}

export class AudioRinger {
  private ctx: AudioContext | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private active = false;

  private ensureContext(): AudioContext | null {
    if (typeof AudioContext === 'undefined') return null;
    try {
      if (!this.ctx) this.ctx = new AudioContext();
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return this.ctx;
    } catch {
      return null;
    }
  }

  playTone(priority: Priority = 'normal') {
    const ctx = this.ensureContext();
    if (!ctx) return false;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(priority === 'critical' ? 880 : 660, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.12, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.3);
      return true;
    } catch {
      return false;
    }
  }

  startLoop() {
    if (this.active) return;
    this.active = true;
    const pulse = () => {
      this.playTone('critical');
      window.setTimeout(() => this.playTone('critical'), 220);
    };
    pulse();
    this.timer = setInterval(pulse, 1800);
  }

  stopLoop() {
    this.active = false;
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
  }

  dispose() {
    this.stopLoop();
    if (this.ctx) { void this.ctx.close().catch(() => {}); this.ctx = null; }
  }
}

export function onVisibilityForeground(cb: () => void): () => void {
  const handler = () => { if (document.visibilityState === 'visible') cb(); };
  document.addEventListener('visibilitychange', handler);
  return () => document.removeEventListener('visibilitychange', handler);
}

export async function copyText(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand for plain HTTP origins where Clipboard API is restricted.
    }
  }
  if (typeof document === 'undefined') return false;
  // Mount inside any open modal dialog so Radix FocusScope does not steal focus during execCommand('copy').
  const host = document.querySelector('[role="dialog"], [role="alertdialog"]') ?? document.body;
  const el = document.createElement('textarea');
  el.value = text;
  el.setAttribute('readonly', '');
  el.style.position = 'fixed';
  el.style.top = '-9999px';
  el.style.opacity = '0';
  host.appendChild(el);
  try {
    el.focus();
    el.select();
    el.setSelectionRange(0, text.length);
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    host.removeChild(el);
  }
}

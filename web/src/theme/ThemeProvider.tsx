import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Theme } from '@radix-ui/themes';
import { Tooltip } from 'radix-ui';
import radixTheme from '@ui-design/radix-theme.json';
import type { ThemePreference } from '@/domain/models';

type Appearance = 'light' | 'dark';

interface ThemeContextValue {
  preference: ThemePreference;
  appearance: Appearance;
  setPreference: (value: ThemePreference) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const BASELINE = radixTheme.mono.light;

const STORAGE_KEY = 'dinglin.theme_pref';

function readStoredPreference(): ThemePreference {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  } catch {
    // storage unavailable
  }
  return 'system';
}

function systemAppearance(): Appearance {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function ThemeProvider({
  preference,
  onPreferenceChange,
  children,
}: {
  preference?: ThemePreference;
  onPreferenceChange?: (value: ThemePreference) => void;
  children: ReactNode;
}) {
  const [internalPref, setInternalPref] = useState<ThemePreference>(() => readStoredPreference());
  const pref = preference ?? internalPref;
  const [systemMode, setSystemMode] = useState<Appearance>(systemAppearance);

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    const sync = () => setSystemMode(mq.matches ? 'dark' : 'light');
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const appearance: Appearance = pref === 'system' ? systemMode : pref;

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', 'mono');
    if (pref === 'system') root.removeAttribute('data-appearance');
    else root.setAttribute('data-appearance', pref);
    root.classList.add('theme-switching');
    root.classList.toggle('dark', appearance === 'dark');
    const raf = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        root.classList.remove('theme-switching');
      });
    });
    return () => {
      window.cancelAnimationFrame(raf);
      root.classList.remove('theme-switching');
    };
  }, [pref, appearance]);

  const value = useMemo<ThemeContextValue>(() => ({
    preference: pref,
    appearance,
    setPreference: (next) => {
      try { localStorage.setItem(STORAGE_KEY, next); } catch { /* ignore */ }
      if (!preference) setInternalPref(next);
      onPreferenceChange?.(next);
    },
  }), [pref, appearance, preference, onPreferenceChange]);

  const source = appearance === 'dark' ? radixTheme.mono.dark : BASELINE;
  const themeProps = {
    ...source,
    appearance,
    grayColor: 'slate' as const,
    accentColor: 'gray' as const,
    radius: 'medium' as const,
    scaling: '100%' as const,
    panelBackground: 'solid' as const,
  };

  return (
    <ThemeContext.Provider value={value}>
      <Theme {...themeProps}>
        <Tooltip.Provider delayDuration={350}>{children}</Tooltip.Provider>
      </Theme>
    </ThemeContext.Provider>
  );
}

export function useThemePreference(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useThemePreference must be used inside ThemeProvider');
  return ctx;
}

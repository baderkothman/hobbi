import AsyncStorage from '@react-native-async-storage/async-storage';
import { radius, space, fontSize, themes, type ThemeColors } from '@hobbi/design-tokens';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AccessibilityInfo, useColorScheme } from 'react-native';

export type ThemePreference = 'light' | 'dark' | 'system';

const THEME_KEY = 'hobbi.theme';

interface ThemeValue {
  scheme: 'light' | 'dark';
  colors: ThemeColors;
  preference: ThemePreference;
  reduceMotion: boolean;
  setPreference(p: ThemePreference): void;
  radius: typeof radius;
  space: typeof space;
  fontSize: typeof fontSize;
}

const ThemeContext = createContext<ThemeValue | null>(null);

/** Native theme from @hobbi/design-tokens (the Stitch palette, FD-15; no per-screen palettes). Preferences are stored on the device. */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [preference, setPref] = useState<ThemePreference>('system');
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    void AsyncStorage.getItem(THEME_KEY).then((t) => {
      if (t === 'light' || t === 'dark' || t === 'system') setPref(t);
    });
    // The material preference from the Liquid Glass era (FD-10, superseded by FD-15) is no longer read.
    void AsyncStorage.removeItem('hobbi.material');
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => sub.remove();
  }, []);

  const setPreference = useCallback((p: ThemePreference) => {
    setPref(p);
    void AsyncStorage.setItem(THEME_KEY, p);
  }, []);

  const scheme: 'light' | 'dark' = preference === 'system' ? (system === 'dark' ? 'dark' : 'light') : preference;

  const value = useMemo<ThemeValue>(
    () => ({
      scheme,
      colors: themes[scheme],
      preference,
      reduceMotion,
      setPreference,
      radius,
      space,
      fontSize,
    }),
    [scheme, preference, reduceMotion, setPreference],
  );
  return <ThemeContext value={value}>{children}</ThemeContext>;
}

export function useTheme(): ThemeValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}

/** React Native shadow props from the supplied shadow scale (iOS shadow*, Android elevation). */
export function shadowStyle(scheme: 'light' | 'dark', level: 1 | 2 | 3) {
  const opacity = scheme === 'dark' ? [0.3, 0.35, 0.55][level - 1] : [0.06, 0.11, 0.26][level - 1];
  return {
    shadowColor: scheme === 'dark' ? '#000' : '#18181B',
    shadowOpacity: opacity,
    shadowRadius: [7, 18, 35][level - 1],
    shadowOffset: { width: 0, height: [4, 14, 24][level - 1] ?? 4 },
    elevation: [2, 6, 12][level - 1],
  };
}

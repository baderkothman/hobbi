import AsyncStorage from '@react-native-async-storage/async-storage';
import { materials, radius, space, fontSize, themes, type MaterialSet, type ThemeColors } from '@hobbi/design-tokens';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AccessibilityInfo, useColorScheme } from 'react-native';

export type ThemePreference = 'light' | 'dark' | 'system';
export type MaterialPreference = 'auto' | 'glass' | 'opaque';

const THEME_KEY = 'hobbi.theme';
const MATERIAL_KEY = 'hobbi.material';

interface ThemeValue {
  scheme: 'light' | 'dark';
  colors: ThemeColors;
  materials: MaterialSet;
  preference: ThemePreference;
  materialPreference: MaterialPreference;
  /** True when surfaces must be opaque: the in-app switch, or iOS "Reduce Transparency" when on auto. */
  reduceTransparency: boolean;
  reduceMotion: boolean;
  setPreference(p: ThemePreference): void;
  setMaterialPreference(p: MaterialPreference): void;
  radius: typeof radius;
  space: typeof space;
  fontSize: typeof fontSize;
}

const ThemeContext = createContext<ThemeValue | null>(null);

/** Native theme from @hobbi/design-tokens (no per-screen palettes). Preferences are stored on the device. */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [preference, setPref] = useState<ThemePreference>('system');
  const [materialPreference, setMaterialPref] = useState<MaterialPreference>('auto');
  const [osReduceTransparency, setOsReduceTransparency] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    void AsyncStorage.multiGet([THEME_KEY, MATERIAL_KEY]).then(([[, t], [, m]]) => {
      if (t === 'light' || t === 'dark' || t === 'system') setPref(t);
      if (m === 'auto' || m === 'glass' || m === 'opaque') setMaterialPref(m);
    });
    void AccessibilityInfo.isReduceTransparencyEnabled().then(setOsReduceTransparency).catch(() => undefined);
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => undefined);
    const subs = [
      AccessibilityInfo.addEventListener('reduceTransparencyChanged', setOsReduceTransparency),
      AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion),
    ];
    return () => subs.forEach((s) => s.remove());
  }, []);

  const setPreference = useCallback((p: ThemePreference) => {
    setPref(p);
    void AsyncStorage.setItem(THEME_KEY, p);
  }, []);
  const setMaterialPreference = useCallback((p: MaterialPreference) => {
    setMaterialPref(p);
    void AsyncStorage.setItem(MATERIAL_KEY, p);
  }, []);

  const scheme: 'light' | 'dark' = preference === 'system' ? (system === 'dark' ? 'dark' : 'light') : preference;
  const reduceTransparency = materialPreference === 'opaque' || (materialPreference === 'auto' && osReduceTransparency);

  const value = useMemo<ThemeValue>(
    () => ({
      scheme,
      colors: themes[scheme],
      materials: materials[scheme],
      preference,
      materialPreference,
      reduceTransparency,
      reduceMotion,
      setPreference,
      setMaterialPreference,
      radius,
      space,
      fontSize,
    }),
    [scheme, preference, materialPreference, reduceTransparency, reduceMotion, setPreference, setMaterialPreference],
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
    shadowColor: scheme === 'dark' ? '#000' : '#203832',
    shadowOpacity: opacity,
    shadowRadius: [7, 18, 35][level - 1],
    shadowOffset: { width: 0, height: [4, 14, 24][level - 1] ?? 4 },
    elevation: [2, 6, 12][level - 1],
  };
}

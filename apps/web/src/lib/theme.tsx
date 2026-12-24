'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export type ThemePreference = 'light' | 'dark' | 'system';
export type MaterialPreference = 'glass' | 'opaque' | 'auto';

export const THEME_COOKIE = 'hobbi_theme';
export const MATERIAL_COOKIE = 'hobbi_material';

/**
 * Runs in <head> before first paint (no flash, no hydration mismatch): reads the saved preferences,
 * resolves "system", and sets `data-theme` / `data-material` on <html>. `auto` material leaves the
 * attribute off so `prefers-reduced-transparency` and the `@supports` fallback in tokens.css apply.
 */
export const themeBootstrapScript = `(function(){try{var c=document.cookie,d=document.documentElement;
var t=(c.match(/(?:^|; )${THEME_COOKIE}=(light|dark|system)/)||[])[1]||'system';
var m=(c.match(/(?:^|; )${MATERIAL_COOKIE}=(glass|opaque|auto)/)||[])[1]||'auto';
var r=t==='system'?(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):t;
d.setAttribute('data-theme',r);d.setAttribute('data-theme-pref',t);
if(m!=='auto')d.setAttribute('data-material',m);}catch(e){}})();`;

function readCookie(name: string): string | undefined {
  return document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`))?.[1];
}
function writeCookie(name: string, value: string) {
  document.cookie = `${name}=${value}; Path=/; Max-Age=31536000; SameSite=Lax`;
}

interface ThemeContextValue {
  theme: ThemePreference;
  resolvedTheme: 'light' | 'dark';
  material: MaterialPreference;
  setTheme(theme: ThemePreference): void;
  setMaterial(material: MaterialPreference): void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function systemDark() {
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemePreference>('system');
  const [material, setMaterialState] = useState<MaterialPreference>('auto');
  const [resolvedTheme, setResolved] = useState<'light' | 'dark'>('light');

  useEffect(() => {
    const t = readCookie(THEME_COOKIE);
    const m = readCookie(MATERIAL_COOKIE);
    /* eslint-disable react-hooks/set-state-in-effect -- syncing with values only the browser knows */
    if (t === 'light' || t === 'dark' || t === 'system') setThemeState(t);
    if (m === 'glass' || m === 'opaque' || m === 'auto') setMaterialState(m);
    setResolved(document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light');
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  useEffect(() => {
    const apply = () => {
      const r = theme === 'system' ? (systemDark() ? 'dark' : 'light') : theme;
      document.documentElement.setAttribute('data-theme', r);
      document.documentElement.setAttribute('data-theme-pref', theme);
      setResolved(r);
    };
    apply();
    if (theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);

  const setTheme = useCallback((next: ThemePreference) => {
    writeCookie(THEME_COOKIE, next);
    setThemeState(next);
  }, []);

  const setMaterial = useCallback((next: MaterialPreference) => {
    writeCookie(MATERIAL_COOKIE, next);
    if (next === 'auto') document.documentElement.removeAttribute('data-material');
    else document.documentElement.setAttribute('data-material', next);
    setMaterialState(next);
  }, []);

  const value = useMemo(() => ({ theme, resolvedTheme, material, setTheme, setMaterial }), [theme, resolvedTheme, material, setTheme, setMaterial]);
  return <ThemeContext value={value}>{children}</ThemeContext>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}

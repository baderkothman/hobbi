import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiError } from '@hobbi/api-client';
import { catalogs, dir, interpolate, intlLocale, isLocale, type Catalog, type Locale } from '@hobbi/i18n';
import { getLocales } from 'expo-localization';
import * as Updates from 'expo-updates';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { DevSettings, I18nManager } from 'react-native';
import { ar, en, type Messages } from '@/i18n/messages';

const LANG_KEY = 'hobbi.lang';
/** The locale a direction reload was last attempted for; stops a reload loop where RTL can't apply. */
const DIR_RELOAD_KEY = 'hobbi.dirReload';

interface I18nValue {
  locale: Locale;
  rtl: boolean;
  m: Messages;
  catalog: Catalog;
  f: typeof interpolate;
  formatDateTime(iso: string, options?: Intl.DateTimeFormatOptions): string;
  formatRelative(iso: string): string;
  errorMessage(error: unknown): string;
  /** Saves the language; switching direction reloads the app. Returns false when a manual restart is needed. */
  setLocale(next: Locale): Promise<boolean>;
}

const I18nContext = createContext<I18nValue | null>(null);

function deviceLocale(): Locale {
  return getLocales()[0]?.languageCode === 'ar' ? 'ar' : 'en';
}

/**
 * Applies the native layout direction for a locale. React Native reads it at start-up, so a change
 * needs a reload: `Updates.reloadAsync()` in builds, `DevSettings.reload()` in development. Neither
 * works in Expo Go for RTL (G-13); the person is then asked to restart.
 */
async function applyDirection(locale: Locale): Promise<boolean> {
  const rtl = dir(locale) === 'rtl';
  if (I18nManager.isRTL === rtl) {
    await AsyncStorage.removeItem(DIR_RELOAD_KEY);
    return true;
  }
  // Already reloaded once for this locale and the direction still didn't apply (Expo Go): stop.
  if ((await AsyncStorage.getItem(DIR_RELOAD_KEY)) === locale) return false;
  await AsyncStorage.setItem(DIR_RELOAD_KEY, locale);
  I18nManager.allowRTL(rtl);
  I18nManager.forceRTL(rtl);
  try {
    await Updates.reloadAsync();
    return true;
  } catch {
    if (__DEV__) {
      DevSettings.reload();
      return true;
    }
    return false;
  }
}

/**
 * Intl.DateTimeFormat when the runtime has it; otherwise an unambiguous `YYYY-MM-DD HH:mm`
 * (Hermes in Expo Go ships without Intl date formatting; see FRONTEND_TEST_RESULTS).
 */
function formatDate(tag: string, iso: string, options?: Intl.DateTimeFormatOptions): string {
  const date = new Date(iso);
  if (typeof Intl !== 'undefined' && typeof Intl.DateTimeFormat === 'function') {
    return new Intl.DateTimeFormat(tag, options ?? { dateStyle: 'medium', timeStyle: 'short' }).format(date);
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return options?.timeStyle === undefined && options?.dateStyle ? day : `${day} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => (I18nManager.isRTL ? 'ar' : deviceLocale()));

  useEffect(() => {
    void AsyncStorage.getItem(LANG_KEY).then((saved) => {
      const next = isLocale(saved) ? saved : deviceLocale();
      setLocaleState(next);
      void applyDirection(next);
    });
  }, []);

  const setLocale = useCallback(async (next: Locale) => {
    await AsyncStorage.setItem(LANG_KEY, next);
    setLocaleState(next);
    return applyDirection(next);
  }, []);

  const value = useMemo<I18nValue>(() => {
    const tag = intlLocale(locale);
    const catalog = catalogs[locale];
    return {
      locale,
      rtl: dir(locale) === 'rtl',
      m: locale === 'ar' ? ar : en,
      catalog,
      f: interpolate,
      formatDateTime: (iso, options) => formatDate(tag, iso, options),
      formatRelative: (iso) => {
        // Hermes in Expo Go has no Intl.RelativeTimeFormat; fall back to an absolute time.
        if (typeof Intl === 'undefined' || typeof Intl.RelativeTimeFormat !== 'function') return formatDate(tag, iso);
        const seconds = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
        const abs = Math.abs(seconds);
        const rtf = new Intl.RelativeTimeFormat(tag, { numeric: 'auto' });
        if (abs < 60) return rtf.format(seconds, 'second');
        if (abs < 3600) return rtf.format(Math.round(seconds / 60), 'minute');
        if (abs < 86400) return rtf.format(Math.round(seconds / 3600), 'hour');
        return rtf.format(Math.round(seconds / 86400), 'day');
      },
      errorMessage: (error) => {
        if (error instanceof ApiError) {
          if (error.code) return catalog.errors[error.code];
          if (error.failure.kind === 'network') return catalog.failures.network;
          if (error.failure.kind === 'server') return catalog.failures.server;
        }
        return catalog.failures.unexpected;
      },
      setLocale,
    };
  }, [locale, setLocale]);

  return <I18nContext value={value}>{children}</I18nContext>;
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside I18nProvider');
  return ctx;
}

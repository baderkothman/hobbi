'use client';

import { interpolate, type Catalog } from '@hobbi/i18n';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { catalogs, dir, intlLocale, messages, type Locale, type Messages } from '@/i18n';
import { ApiError } from '@hobbi/api-client';

interface I18nValue {
  locale: Locale;
  dir: 'ltr' | 'rtl';
  m: Messages;
  catalog: Catalog;
  /** Interpolates `{name}` placeholders. */
  f(template: string, values: Record<string, string | number>): string;
  formatDateTime(iso: string, options?: Intl.DateTimeFormatOptions & { timeZone?: string }): string;
  formatRelative(iso: string): string;
  /** A localized, actionable message for any thrown error (by problem `code`, then by failure kind). */
  errorMessage(error: unknown): string;
}

const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  const value = useMemo<I18nValue>(() => {
    const tag = intlLocale(locale);
    const catalog = catalogs[locale];
    return {
      locale,
      dir: dir(locale),
      m: messages[locale],
      catalog,
      f: interpolate,
      formatDateTime: (iso, options) =>
        new Intl.DateTimeFormat(tag, options ?? { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)),
      formatRelative: (iso) => {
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
          const kind = error.failure.kind;
          if (kind === 'network') return catalog.failures.network;
          if (kind === 'server') return catalog.failures.server;
        }
        return catalog.failures.unexpected;
      },
    };
  }, [locale]);
  return <I18nContext value={value}>{children}</I18nContext>;
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside I18nProvider');
  return ctx;
}

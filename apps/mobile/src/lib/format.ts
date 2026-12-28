import type { components } from '@hobbi/api-client';
import { intlLocale } from '@hobbi/i18n';
import { useMemo } from 'react';
import { useI18n } from './i18n';

type Money = components['schemas']['Money'];

// Building an Intl formatter is slow, much more so with the formatjs polyfill in Expo Go, and a list
// renders several per card. Keep one per locale and options. A constructor that throws (an unknown
// time zone) caches nothing, so the fallbacks below still run.
const dateFormats = new Map<string, Intl.DateTimeFormat>();
const numberFormats = new Map<string, Intl.NumberFormat>();
function dateFormat(tag: string, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${tag}|${JSON.stringify(opts)}`;
  let fmt = dateFormats.get(key);
  if (!fmt) dateFormats.set(key, (fmt = new Intl.DateTimeFormat(tag, opts)));
  return fmt;
}
function numberFormat(tag: string, opts: Intl.NumberFormatOptions = {}): Intl.NumberFormat {
  const key = `${tag}|${JSON.stringify(opts)}`;
  let fmt = numberFormats.get(key);
  if (!fmt) numberFormats.set(key, (fmt = new Intl.NumberFormat(tag, opts)));
  return fmt;
}

/**
 * Formatting for the J1 screens, matching the web `useFormat`. Expo Go's Intl comes from the formatjs
 * polyfill with the "golden" time-zone set only (intl-polyfills.ts), so a venue zone outside that set
 * throws RangeError; the formatter then falls back to UTC and says so, instead of crashing the screen.
 */
export function useFormat() {
  const { locale, m, f } = useI18n();
  return useMemo(() => {
    const tag = intlLocale(locale);
    const zoned = (iso: string, timeZone: string, opts: Intl.DateTimeFormatOptions) => {
      try {
        return dateFormat(tag, { ...opts, timeZone }).format(new Date(iso));
      } catch {
        return `${dateFormat(tag, { ...opts, timeZone: 'UTC' }).format(new Date(iso))} UTC`;
      }
    };
    return {
      money: (price: Money | null | undefined) => {
        if (!price || price.amountMinor === 0) return m.ui.free;
        return numberFormat(tag, { style: 'currency', currency: price.currency, maximumFractionDigits: price.amountMinor % 100 === 0 ? 0 : 2 }).format(price.amountMinor / 100);
      },
      /** A session time in the venue's own time zone. */
      sessionTime: (iso: string, timeZone: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) =>
        zoned(iso, timeZone, opts),
      date: (iso: string, opts: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }) => dateFormat(tag, opts).format(new Date(iso)),
      distance: (km: number) => {
        const digits = km < 10 ? 1 : 0;
        try {
          return numberFormat(tag, { style: 'unit', unit: 'kilometer', maximumFractionDigits: digits }).format(km);
        } catch {
          // Unit formatting can be missing from the Hermes polyfill data.
          return `${numberFormat(tag, { maximumFractionDigits: digits }).format(km)} km`;
        }
      },
      seats: (n: number | null | undefined) =>
        n == null ? '' : n === 0 ? m.ui.full : n === 1 ? m.ui.oneSeatLeft : f(m.ui.seatsLeft, { n: numberFormat(tag).format(n) }),
      number: (n: number) => numberFormat(tag).format(n),
    };
  }, [locale, m, f]);
}

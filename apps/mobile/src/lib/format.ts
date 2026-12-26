import type { components } from '@hobbi/api-client';
import { intlLocale } from '@hobbi/i18n';
import { useMemo } from 'react';
import { useI18n } from './i18n';

type Money = components['schemas']['Money'];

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
        return new Intl.DateTimeFormat(tag, { ...opts, timeZone }).format(new Date(iso));
      } catch {
        return `${new Intl.DateTimeFormat(tag, { ...opts, timeZone: 'UTC' }).format(new Date(iso))} UTC`;
      }
    };
    return {
      money: (price: Money | null | undefined) => {
        if (!price || price.amountMinor === 0) return m.ui.free;
        return new Intl.NumberFormat(tag, { style: 'currency', currency: price.currency, maximumFractionDigits: price.amountMinor % 100 === 0 ? 0 : 2 }).format(price.amountMinor / 100);
      },
      /** A session time in the venue's own time zone. */
      sessionTime: (iso: string, timeZone: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) =>
        zoned(iso, timeZone, opts),
      date: (iso: string, opts: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }) => new Intl.DateTimeFormat(tag, opts).format(new Date(iso)),
      seats: (n: number | null | undefined) =>
        n == null ? '' : n === 0 ? m.ui.full : n === 1 ? m.ui.oneSeatLeft : f(m.ui.seatsLeft, { n: new Intl.NumberFormat(tag).format(n) }),
      number: (n: number) => new Intl.NumberFormat(tag).format(n),
    };
  }, [locale, m, f]);
}

import { ar } from './ar.js';
import type { Catalog } from './catalog.js';
import { en } from './en.js';

export type { Catalog, CategorySlug } from './catalog.js';

export const locales = ['en', 'ar'] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = 'en';

export const catalogs: Record<Locale, Catalog> = { en, ar };

export function isLocale(value: unknown): value is Locale {
  return value === 'en' || value === 'ar';
}

/** Text direction for a locale. */
export function dir(locale: Locale): 'ltr' | 'rtl' {
  return locale === 'ar' ? 'rtl' : 'ltr';
}

/**
 * The BCP 47 tag for `Intl` formatting. Arabic uses Western digits until markets are decided
 * (FD-07, Q-06). English uses day-month order and the 24-hour clock, like the venues' locale.
 */
export function intlLocale(locale: Locale): string {
  return locale === 'ar' ? 'ar-u-nu-latn' : 'en-GB';
}

/** Replaces `{name}` placeholders. */
export function interpolate(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (key in values ? String(values[key]) : match));
}

export { deviceTimeZone, utcToZonedLocal, zonedToUtc } from './time.js';

/** The localized category name, falling back to the API's English name for unknown slugs. */
export function categoryName(locale: Locale, slug: string, apiName?: string): string {
  return (catalogs[locale].categories as Record<string, string>)[slug] ?? apiName ?? slug;
}
export * from './areas.js';

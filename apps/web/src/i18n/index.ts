import { catalogs, dir, intlLocale, isLocale, locales, type Locale } from '@hobbi/i18n';
import { ar } from './messages/ar';
import { en, type Messages } from './messages/en';

export { catalogs, dir, intlLocale, isLocale, locales, type Locale, type Messages };

export const messages: Record<Locale, Messages> = { en, ar };

/** Cookie that remembers the chosen language (read by `proxy.ts`). */
export const LANG_COOKIE = 'hobbi_lang';

/** Replaces the locale prefix of a pathname, e.g. `/en/settings` → `/ar/settings`. */
export function switchLocalePath(pathname: string, next: Locale): string {
  const rest = pathname.replace(/^\/(en|ar)(?=\/|$)/, '');
  return `/${next}${rest || ''}`;
}

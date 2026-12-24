import { NextResponse, type NextRequest } from 'next/server';

const LOCALES = ['en', 'ar'] as const;
type Locale = (typeof LOCALES)[number];
const LANG_COOKIE = 'hobbi_lang';

/** Picks the first supported language from Accept-Language, honouring q-values. */
function fromAcceptLanguage(header: string | null): Locale | null {
  if (!header) return null;
  const ranked = header
    .split(',')
    .map((part) => {
      const [tag = '', ...params] = part.trim().split(';');
      const q = params.find((p) => p.trim().startsWith('q='));
      return { lang: tag.toLowerCase().split('-')[0], q: q ? Number(q.trim().slice(2)) : 1 };
    })
    .filter((x) => x.q > 0)
    .sort((a, b) => b.q - a.q);
  return (ranked.find((x) => LOCALES.includes(x.lang as Locale))?.lang as Locale | undefined) ?? null;
}

/**
 * Every page lives under `/{lang}`. A path without a supported prefix is redirected to the
 * language from the `hobbi_lang` cookie, then Accept-Language, then English. This also covers
 * the API's fixed links (`/reset-password`, `/club-invitations/accept`), keeping their query string.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const first = pathname.split('/')[1];
  if (LOCALES.includes(first as Locale)) return NextResponse.next();
  const cookie = request.cookies.get(LANG_COOKIE)?.value;
  const locale: Locale = LOCALES.includes(cookie as Locale) ? (cookie as Locale) : (fromAcceptLanguage(request.headers.get('accept-language')) ?? 'en');
  const url = request.nextUrl.clone();
  url.pathname = `/${locale}${pathname === '/' ? '' : pathname}`;
  url.search = search;
  return NextResponse.redirect(url);
}

export const config = {
  // Skip Next internals, metadata files and anything with a file extension.
  matcher: ['/((?!_next/|favicon.ico|.*\\..*).*)'],
};

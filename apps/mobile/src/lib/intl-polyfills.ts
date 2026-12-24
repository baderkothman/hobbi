/**
 * Intl for Hermes (G-16, approved): Expo Go's Hermes lacks Intl.DateTimeFormat, RelativeTimeFormat and
 * PluralRules. Each `polyfill.js` installs only when the runtime's implementation is missing or
 * incomplete, so builds with full Intl keep the native one. Order matters (formatjs docs):
 * canonical locales → Locale → PluralRules → NumberFormat → RelativeTimeFormat → DateTimeFormat.
 * Only English and Arabic data, plus the "golden" timezone set (covers Europe/Budapest and the
 * other common IANA zones venues use).
 */
import '@formatjs/intl-getcanonicallocales/polyfill.js';
import '@formatjs/intl-locale/polyfill.js';
import '@formatjs/intl-pluralrules/polyfill.js';
import '@formatjs/intl-pluralrules/locale-data/en.js';
import '@formatjs/intl-pluralrules/locale-data/ar.js';
import '@formatjs/intl-numberformat/polyfill.js';
import '@formatjs/intl-numberformat/locale-data/en.js';
import '@formatjs/intl-numberformat/locale-data/ar.js';
import '@formatjs/intl-relativetimeformat/polyfill.js';
import '@formatjs/intl-relativetimeformat/locale-data/en.js';
import '@formatjs/intl-relativetimeformat/locale-data/ar.js';
import '@formatjs/intl-datetimeformat/polyfill.js';
import '@formatjs/intl-datetimeformat/locale-data/en.js';
import '@formatjs/intl-datetimeformat/locale-data/ar.js';
import '@formatjs/intl-datetimeformat/add-golden-tz.js';

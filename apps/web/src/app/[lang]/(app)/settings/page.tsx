'use client';

import { BanIcon, ChevronRightIcon, ShieldCheckIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { LANG_COOKIE, switchLocalePath, type Locale } from '@/i18n';
import { devGalleryEnabled } from '@/lib/env';
import { useI18n } from '@/lib/i18n-context';
import { useRealtime } from '@/lib/realtime';
import { useTheme, type ThemePreference } from '@/lib/theme';

/** E24: language and appearance. Stored on this device (G-06: no server preference yet). */
export default function SettingsPage() {
  const { m, locale } = useI18n();
  const { theme, setTheme } = useTheme();
  const pathname = usePathname();
  const realtime = useRealtime();
  function changeLanguage(next: string) {
    if (next !== 'en' && next !== 'ar') return;
    document.cookie = `${LANG_COOKIE}=${next}; Path=/; Max-Age=31536000; SameSite=Lax`;
    // A full navigation re-renders <html lang dir> on the server for the new language.
    window.location.assign(switchLocalePath(pathname, next as Locale));
  }

  const segment = 'min-h-10 rounded-[calc(var(--hb-radius-m)-2px)] px-4 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[state=on]:hover:bg-primary';
  const row = 'flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/60';

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 p-4 md:p-8">
      <h1 className="text-3xl font-semibold">{m.settings.title}</h1>

      <section className="flex flex-wrap items-center justify-between gap-4 rounded-[var(--hb-radius-l)] border border-border bg-card p-5" aria-labelledby="settings-language">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 id="settings-language" className="font-semibold">
            {m.settings.language}
          </h2>
          <p className="text-sm text-muted-foreground">{m.settings.languageHint}</p>
        </div>
        <ToggleGroup type="single" value={locale} onValueChange={changeLanguage} className="rounded-[var(--hb-radius-m)] border border-border bg-muted/50 p-1" aria-label={m.settings.language}>
          <ToggleGroupItem value="en" lang="en" className={segment}>
            English
          </ToggleGroupItem>
          <ToggleGroupItem value="ar" lang="ar" className={segment}>
            العربية
          </ToggleGroupItem>
        </ToggleGroup>
      </section>

      <section className="flex flex-wrap items-center justify-between gap-4 rounded-[var(--hb-radius-l)] border border-border bg-card p-5" aria-labelledby="settings-appearance">
        <h2 id="settings-appearance" className="font-semibold">
          {m.settings.appearance}
        </h2>
        <ToggleGroup
          type="single"
          value={theme}
          onValueChange={(v) => v && setTheme(v as ThemePreference)}
          className="rounded-[var(--hb-radius-m)] border border-border bg-muted/50 p-1"
          aria-label={m.settings.appearance}
        >
          <ToggleGroupItem value="light" className={segment}>
            {m.settings.light}
          </ToggleGroupItem>
          <ToggleGroupItem value="dark" className={segment}>
            {m.settings.dark}
          </ToggleGroupItem>
          <ToggleGroupItem value="system" className={segment}>
            {m.settings.system}
          </ToggleGroupItem>
        </ToggleGroup>
      </section>

      <ul className="divide-y divide-border overflow-hidden rounded-[var(--hb-radius-l)] border border-border bg-card">
        <li>
          <Link href={`/${locale}/settings/security`} className={row}>
            <ShieldCheckIcon className="size-5 text-accent-text" aria-hidden />
            <span className="flex-1 font-medium">{m.settings.securityLink}</span>
            <ChevronRightIcon className="size-5 text-muted-foreground rtl:-scale-x-100" aria-hidden />
          </Link>
        </li>
        <li>
          <Link href={`/${locale}/settings/blocked`} className={row} data-testid="settings-blocked">
            <BanIcon className="size-5 text-accent-text" aria-hidden />
            <span className="flex flex-1 flex-col">
              <span className="font-medium">{m.safety.manageBlocked}</span>
              <span className="text-sm text-muted-foreground">{m.safety.manageBlockedHint}</span>
            </span>
            <ChevronRightIcon className="size-5 text-muted-foreground rtl:-scale-x-100" aria-hidden />
          </Link>
        </li>
      </ul>
      {devGalleryEnabled ? (
        <p className="text-sm text-muted-foreground" data-testid="realtime-status">
          {m.gallery.realtime}: {realtime.connected ? m.gallery.connected : m.gallery.disconnected}
        </p>
      ) : null}
    </div>
  );
}

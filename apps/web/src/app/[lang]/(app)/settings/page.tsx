'use client';

import { BanIcon, ChevronRightIcon, ShieldCheckIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { LANG_COOKIE, switchLocalePath, type Locale } from '@/i18n';
import { devGalleryEnabled } from '@/lib/env';
import { useI18n } from '@/lib/i18n-context';
import { useRealtime } from '@/lib/realtime';
import { useTheme, type ThemePreference } from '@/lib/theme';

/** E24: language, appearance and transparency. Stored on this device (G-06: no server preference yet). */
export default function SettingsPage() {
  const { m, locale } = useI18n();
  const { theme, setTheme, material, setMaterial } = useTheme();
  const pathname = usePathname();
  const realtime = useRealtime();
  const [osReduced, setOsReduced] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-transparency: reduce)');
    const update = () => setOsReduced(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  const reduced = material === 'opaque' || (material === 'auto' && osReduced);

  function changeLanguage(next: string) {
    if (next !== 'en' && next !== 'ar') return;
    document.cookie = `${LANG_COOKIE}=${next}; Path=/; Max-Age=31536000; SameSite=Lax`;
    // A full navigation re-renders <html lang dir> on the server for the new language.
    window.location.assign(switchLocalePath(pathname, next as Locale));
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 p-4 md:p-8">
      <h1 className="text-3xl font-semibold">{m.settings.title}</h1>

      <Card>
        <CardHeader>
          <CardTitle>{m.settings.language}</CardTitle>
          <CardDescription>{m.settings.languageHint}</CardDescription>
        </CardHeader>
        <CardContent>
          <ToggleGroup type="single" value={locale} onValueChange={changeLanguage} variant="outline" aria-label={m.settings.language}>
            <ToggleGroupItem value="en" lang="en" className="min-h-11 px-5">
              English
            </ToggleGroupItem>
            <ToggleGroupItem value="ar" lang="ar" className="min-h-11 px-5">
              العربية
            </ToggleGroupItem>
          </ToggleGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{m.settings.appearance}</CardTitle>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <ToggleGroup
              type="single"
              value={theme}
              onValueChange={(v) => v && setTheme(v as ThemePreference)}
              variant="outline"
              aria-label={m.settings.appearance}
            >
              <ToggleGroupItem value="light" className="min-h-11 px-5">
                {m.settings.light}
              </ToggleGroupItem>
              <ToggleGroupItem value="dark" className="min-h-11 px-5">
                {m.settings.dark}
              </ToggleGroupItem>
              <ToggleGroupItem value="system" className="min-h-11 px-5">
                {m.settings.system}
              </ToggleGroupItem>
            </ToggleGroup>
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="reduce-transparency">{m.settings.transparency}</FieldLabel>
                <FieldDescription>{m.settings.transparencyHint}</FieldDescription>
              </FieldContent>
              <Switch id="reduce-transparency" checked={reduced} onCheckedChange={(on) => setMaterial(on ? 'opaque' : 'glass')} />
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>

      <Link
        href={`/${locale}/settings/security`}
        className="flex min-h-14 items-center gap-3 rounded-[var(--hb-radius-l)] border border-border bg-card px-4 transition-colors hover:bg-muted"
      >
        <ShieldCheckIcon className="size-5 text-accent-text" aria-hidden />
        <span className="flex-1 font-medium">{m.settings.securityLink}</span>
        <ChevronRightIcon className="size-5 rtl:-scale-x-100" aria-hidden />
      </Link>
      <Link
        href={`/${locale}/settings/blocked`}
        className="flex min-h-14 items-center gap-3 rounded-[var(--hb-radius-l)] border border-border bg-card px-4 transition-colors hover:bg-muted"
        data-testid="settings-blocked"
      >
        <BanIcon className="size-5 text-accent-text" aria-hidden />
        <span className="flex flex-1 flex-col">
          <span className="font-medium">{m.safety.manageBlocked}</span>
          <span className="text-sm text-muted-foreground">{m.safety.manageBlockedHint}</span>
        </span>
        <ChevronRightIcon className="size-5 rtl:-scale-x-100" aria-hidden />
      </Link>
      {devGalleryEnabled ? (
        <p className="text-sm text-muted-foreground" data-testid="realtime-status">
          {m.gallery.realtime}: {realtime.connected ? m.gallery.connected : m.gallery.disconnected}
        </p>
      ) : null}
    </div>
  );
}

'use client';

import { categorySlugs, contrastRatio, composite, materials, themes } from '@hobbi/design-tokens';
import { InfoIcon, SearchIcon, ShareIcon } from 'lucide-react';
import { toast } from 'sonner';
import { LogoMark, Wordmark } from '@/components/brand/logo';
import { GlassSurface } from '@/components/glass/glass-surface';
import { ArchArt } from '@/components/states';
import { AttendedBadge, StatusBadge } from '@/components/status-badge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useI18n } from '@/lib/i18n-context';

const COMBOS = [
  { theme: 'light', material: 'glass' },
  { theme: 'dark', material: 'glass' },
  { theme: 'light', material: 'opaque' },
  { theme: 'dark', material: 'opaque' },
] as const;

/** A busy backdrop made from category colours, so glass has something to blur. */
function Backdrop() {
  return (
    <svg aria-hidden viewBox="0 0 400 260" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 size-full">
      <rect width="400" height="260" fill="var(--hb-cat-dance-bg)" />
      <path d="M40 300V90a60 60 0 0 1 120 0v210" fill="none" stroke="var(--hb-cat-dance-ink)" strokeWidth="44" strokeLinecap="round" />
      <path d="M230 300V140a48 48 0 0 1 96 0v160" fill="none" stroke="var(--hb-cat-sports-ink)" strokeWidth="34" strokeLinecap="round" opacity="0.7" />
      <circle cx="190" cy="40" r="20" fill="var(--hb-coral)" />
      <rect x="0" y="200" width="400" height="16" fill="#000" />
      <rect x="0" y="216" width="400" height="16" fill="#fff" />
    </svg>
  );
}

export function Gallery() {
  const { m, locale } = useI18n();
  const minContrast = (['light', 'dark'] as const).map((t) => ({
    theme: t,
    ratio: Math.min(
      ...(['chrome', 'regular', 'thick'] as const).flatMap((k) =>
        ['#000000', '#FFFFFF'].map((bg) => contrastRatio(themes[t].ink, composite(materials[t][k].fill, bg))),
      ),
    ),
  }));

  return (
    <main id="main" className="mx-auto flex max-w-6xl flex-col gap-8 p-4 md:p-8">
      <header className="flex flex-col gap-2">
        <div className="flex items-center gap-3">
          <LogoMark />
          <Wordmark className="text-foreground" />
        </div>
        <h1 className="text-3xl font-semibold">{m.gallery.title}</h1>
        <p className="max-w-[65ch] text-muted-foreground">{m.gallery.lead}</p>
        <p className="text-sm text-muted-foreground" dir="ltr">
          locale={locale} / worst-case ink contrast on glass: {minContrast.map((c) => `${c.theme} ${c.ratio.toFixed(2)}:1`).join(', ')}
        </p>
      </header>

      <section aria-labelledby="materials" className="flex flex-col gap-3">
        <h2 id="materials" className="text-xl font-semibold">
          {m.gallery.materials}
        </h2>
        <div className="grid gap-4 md:grid-cols-2">
          {COMBOS.map((c) => (
            <div
              key={`${c.theme}-${c.material}`}
              data-theme={c.theme}
              data-material={c.material}
              data-testid={`swatch-${c.theme}-${c.material}`}
              className="relative overflow-hidden rounded-[var(--hb-radius-l)] border border-border text-foreground"
            >
              <Backdrop />
              <div className="relative flex flex-col gap-3 p-4">
                <span className="glass glass-regular self-start rounded-full px-3 py-1 text-xs font-semibold">
                  {c.theme === 'light' ? m.settings.light : m.settings.dark} / {c.material === 'glass' ? m.gallery.glass : m.gallery.opaque}
                </span>
                <GlassSurface material="chrome" className="flex items-center gap-2 rounded-full px-3 py-2">
                  <SearchIcon className="size-4" aria-hidden />
                  <span className="text-sm">{m.gallery.search}</span>
                </GlassSurface>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm">{m.gallery.primary}</Button>
                  <Button size="sm" variant="glass">
                    {m.gallery.secondary}
                  </Button>
                  <Button size="icon-sm" variant="glass" aria-label="Share">
                    <ShareIcon />
                  </Button>
                </div>
                <GlassSurface material="regular" className="rounded-[var(--hb-radius-l)] p-3">
                  <bdi className="block font-semibold">{m.gallery.sampleTitle}</bdi>
                  <bdi className="block text-sm">{m.gallery.sampleClub}</bdi>
                  <span className="text-sm">{m.gallery.sampleMeta}</span>
                </GlassSurface>
                <GlassSurface material="thick" className="flex flex-wrap gap-1.5 rounded-[var(--hb-radius-l)] p-3">
                  <StatusBadge domain="booking" status="pending" />
                  <StatusBadge domain="booking" status="approved" />
                  <StatusBadge domain="booking" status="rejected" />
                  <StatusBadge domain="booking" status="cancelled" />
                  <AttendedBadge />
                </GlassSurface>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="controls" className="flex flex-col gap-3">
        <h2 id="controls" className="text-xl font-semibold">
          {m.gallery.controls}
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <Button>{m.gallery.primary}</Button>
          <Button variant="glass">{m.gallery.secondary}</Button>
          <Button variant="outline">{m.common.cancel}</Button>
          <Button variant="destructive">{m.gallery.destructive}</Button>
          <Button variant="link">{m.common.details}</Button>
          <Button disabled>{m.common.saving}</Button>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="g-input">{m.signIn.email}</FieldLabel>
            <Input id="g-input" dir="ltr" placeholder="name@example.com" className="h-11" />
          </Field>
          <Field orientation="horizontal">
            <FieldLabel htmlFor="g-switch">{m.settings.transparency}</FieldLabel>
            <Switch id="g-switch" />
          </Field>
        </div>
        <ToggleGroup type="single" defaultValue="system" variant="outline" aria-label={m.settings.appearance}>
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
      </section>

      <section aria-labelledby="status" className="flex flex-col gap-3">
        <h2 id="status" className="text-xl font-semibold">
          {m.gallery.status}
        </h2>
        <div className="flex flex-wrap gap-2">
          {(['pending', 'approved', 'rejected', 'cancelled', 'expired'] as const).map((s) => (
            <StatusBadge key={s} domain="booking" status={s} />
          ))}
          <AttendedBadge />
          {(['waiting', 'offered', 'accepted', 'expired'] as const).map((s) => (
            <StatusBadge key={`w-${s}`} domain="waitlist" status={s} />
          ))}
          {(['unverified', 'pending', 'needs_info', 'verified', 'rejected'] as const).map((s) => (
            <StatusBadge key={`v-${s}`} domain="verification" status={s} />
          ))}
          {(['active', 'past_due', 'inactive'] as const).map((s) => (
            <StatusBadge key={`s-${s}`} domain="subscription" status={s} />
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          {categorySlugs.map((slug) => (
            <span
              key={slug}
              className="inline-flex min-h-9 items-center rounded-full px-3 text-sm font-medium"
              style={{ background: `var(--hb-cat-${slug}-bg)`, color: `var(--hb-cat-${slug}-ink)` }}
            >
              {slug}
            </span>
          ))}
        </div>
      </section>

      <section aria-labelledby="feedback" className="flex flex-col gap-3">
        <h2 id="feedback" className="text-xl font-semibold">
          {m.gallery.feedback}
        </h2>
        <Alert>
          <InfoIcon aria-hidden />
          <AlertTitle>{m.session.expiredTitle}</AlertTitle>
          <AlertDescription>{m.session.expiredBody}</AlertDescription>
        </Alert>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="glass" onClick={() => toast.success(m.gallery.toastText)}>
            {m.gallery.toast}
          </Button>
          <div className="flex w-64 flex-col gap-2" aria-busy="true" aria-label={m.common.loading}>
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
          </div>
        </div>
        <Empty className="border border-dashed border-border">
          <EmptyHeader>
            <EmptyMedia>
              <ArchArt />
            </EmptyMedia>
            <EmptyTitle>{m.gallery.empty}</EmptyTitle>
            <EmptyDescription>{m.gallery.emptyBody}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      </section>
    </main>
  );
}

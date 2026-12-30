'use client';

import { ApiError, uploadMedia, UPLOAD_LIMITS, type MediaView, type UploadPurpose, type components } from '@hobbi/api-client';
import { categoryName } from '@hobbi/i18n';
import type { UseQueryResult, UseInfiniteQueryResult } from '@tanstack/react-query';
import { ChevronLeftIcon, ChevronRightIcon, ImageUpIcon, LockIcon, ShieldCheckIcon, TriangleAlertIcon, UploadIcon } from 'lucide-react';
import Link from 'next/link';
import { useId, useRef, useState, type ReactNode } from 'react';
import { cn } from 'cn';
import { ArchArt, ErrorState } from '@/components/states';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldLabel } from '@/components/ui/field';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { intlLocale } from '@/i18n';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useI18n } from '@/lib/i18n-context';

type S = components['schemas'];

// ------------------------------------------------------------------ layout

/** `level={2}` when the header sits inside another page (for example a case beside the admin queue), so the page keeps one `h1`. */
export function PageHeader({ title, lead, actions, backHref, level = 1 }: { title: ReactNode; lead?: ReactNode; actions?: ReactNode; backHref?: string; level?: 1 | 2 }) {
  const Heading = level === 1 ? 'h1' : 'h2';
  const { m } = useI18n();
  return (
    <header className="flex flex-col gap-2">
      {backHref ? (
        <Link href={backHref} className="inline-flex min-h-11 w-fit items-center gap-1 text-sm font-medium text-accent-text hover:underline">
          <ChevronLeftIcon className="size-4 rtl:-scale-x-100" aria-hidden />
          {m.ui.back}
        </Link>
      ) : null}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <Heading className="text-2xl font-semibold tracking-tight md:text-[32px] md:leading-10">{title}</Heading>
          {lead ? <p className="max-w-[65ch] text-muted-foreground">{lead}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
      </div>
    </header>
  );
}

export function Page({ children, wide }: { children: ReactNode; wide?: boolean }) {
  // `wide` lines up with the 1200 px top bar (Stitch W02); narrow pages keep a readable 768 px column.
  return <div className={cn('mx-auto flex w-full flex-col gap-6 px-4 py-6 md:px-6 md:py-8', wide ? 'max-w-[1200px]' : 'max-w-3xl')}>{children}</div>;
}

// ------------------------------------------------------------------ formatting

/** Money from minor units; amounts are informational (payment happens with the club). */
export function useFormat() {
  const { locale, m } = useI18n();
  const tag = intlLocale(locale);
  return {
    money: (price: S['Money'] | null | undefined) => {
      if (!price || price.amountMinor === 0) return m.ui.free;
      return new Intl.NumberFormat(tag, { style: 'currency', currency: price.currency, maximumFractionDigits: price.amountMinor % 100 === 0 ? 0 : 2 }).format(price.amountMinor / 100);
    },
    /** A session time in the venue's own time zone. */
    sessionTime: (iso: string, timeZone: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) =>
      new Intl.DateTimeFormat(tag, { ...opts, timeZone }).format(new Date(iso)),
    /** "Tue 29 Dec, 18:30–20:00" in the venue's time zone; the end keeps its date when it falls on another day. */
    sessionRange: (startsAt: string, endsAt: string, timeZone: string) => {
      const day = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
      const full = new Intl.DateTimeFormat(tag, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone });
      const end = day(startsAt) === day(endsAt) ? new Intl.DateTimeFormat(tag, { hour: '2-digit', minute: '2-digit', timeZone }) : full;
      return `${full.format(new Date(startsAt))} – ${end.format(new Date(endsAt))}`;
    },
    date: (iso: string, opts: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }) => new Intl.DateTimeFormat(tag, opts).format(new Date(iso)),
    seats: (n: number | null | undefined) => (n == null ? '' : n === 0 ? m.ui.full : n === 1 ? m.ui.oneSeatLeft : m.ui.seatsLeft.replace('{n}', new Intl.NumberFormat(tag).format(n))),
    number: (n: number) => new Intl.NumberFormat(tag).format(n),
    distance: (km: number) => new Intl.NumberFormat(tag, { style: 'unit', unit: 'kilometer', maximumFractionDigits: km < 10 ? 1 : 0 }).format(km),
  };
}

// ------------------------------------------------------------------ query states

export function ListSkeleton({ rows = 4 }: { rows?: number }) {
  const { m } = useI18n();
  return (
    <div role="status" className="flex flex-col gap-3" aria-busy="true" aria-label={m.common.loading}>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-20 w-full rounded-[var(--hb-radius-l)]" />
      ))}
    </div>
  );
}

export function EmptyBlock({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <Empty className="rounded-[var(--hb-radius-l)] border border-dashed border-border">
      <EmptyHeader>
        <EmptyMedia>
          <ArchArt />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        {body ? <EmptyDescription>{body}</EmptyDescription> : null}
      </EmptyHeader>
      {action ? <EmptyContent>{action}</EmptyContent> : null}
    </Empty>
  );
}

/** Pending → skeleton, error → localized error with retry, otherwise the content. */
export function QueryView<T>({ query, children, skeleton }: { query: UseQueryResult<T>; children: (data: T) => ReactNode; skeleton?: ReactNode }) {
  if (query.isPending) return <>{skeleton ?? <ListSkeleton />}</>;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  return <>{children(query.data)}</>;
}

export function LoadMore({ query }: { query: Pick<UseInfiniteQueryResult, 'hasNextPage' | 'isFetchingNextPage' | 'fetchNextPage'> }) {
  const { m } = useI18n();
  if (!query.hasNextPage) return null;
  return (
    <Button variant="secondary" className="self-center" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
      {m.ui.loadMore}
    </Button>
  );
}

// ------------------------------------------------------------------ confirmation

/**
 * Confirmation for destructive or irreversible actions only (UX law 14), naming the exact target.
 * With `reasonLabel`, a reason field is shown and passed to `onConfirm`.
 */
export function ConfirmButton({
  trigger,
  title,
  body,
  confirmLabel,
  reasonLabel,
  reasonRequired,
  reasonMinLength = 0,
  onConfirm,
  pending,
  variant = 'destructive',
}: {
  trigger: ReactNode;
  title: string;
  body: string;
  confirmLabel: string;
  reasonLabel?: string;
  reasonRequired?: boolean;
  /** Disables the confirm button until the reason has this many characters (e.g. the API's 3 for admin actions). */
  reasonMinLength?: number;
  onConfirm: (reason: string) => void;
  pending?: boolean;
  variant?: 'destructive' | 'default';
}) {
  const { m } = useI18n();
  const [reason, setReason] = useState('');
  const id = useId();
  return (
    <AlertDialog onOpenChange={(open) => !open && setReason('')}>
      {trigger}
      <AlertDialogContent className="surface surface-raised">
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{body}</AlertDialogDescription>
        </AlertDialogHeader>
        {reasonLabel ? (
          <Field>
            <FieldLabel htmlFor={id}>{reasonLabel}</FieldLabel>
            <Textarea id={id} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
          </Field>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel>{m.common.cancel}</AlertDialogCancel>
          <AlertDialogAction
            className={variant === 'destructive' ? 'bg-coral-soft text-coral-ink hover:bg-coral-soft' : undefined}
            disabled={pending || (reasonRequired && reason.trim().length === 0) || reason.trim().length < reasonMinLength}
            onClick={() => onConfirm(reason.trim())}
          >
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

// ------------------------------------------------------------------ media upload

const FORBIDDEN_HEADERS = new Set(['content-length', 'host', 'connection']);

/** PUT with progress (fetch has no upload progress). */
function xhrPut(url: string, method: string, headers: Record<string, string>, file: File, onProgress: (ratio: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    // Browsers set Content-Length (and Host) themselves and refuse them from scripts, logging an error.
    for (const [k, v] of Object.entries(headers)) if (!FORBIDDEN_HEADERS.has(k.toLowerCase())) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Upload failed with ${xhr.status}`)));
    xhr.onerror = () => reject(new Error('Upload failed'));
    xhr.send(file);
  });
}

type ImageLike = { mediaId: string; status: string; url: string | null } | null | undefined;

/**
 * Upload control for any media purpose. Checks type and size first (the API stays authoritative),
 * shows real progress, then the moderation state: public images stay visible to their owner only
 * until approved (BR-MED-3); documents are private.
 */
export function MediaUpload({
  purpose,
  clubId,
  label,
  current,
  onUploaded,
  testId,
}: {
  purpose: UploadPurpose;
  clubId?: string;
  label: string;
  current?: ImageLike;
  onUploaded: (media: MediaView) => void;
  testId?: string;
}) {
  const { m, catalog, errorMessage } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ url: string; status: string } | null>(null);
  const limits = UPLOAD_LIMITS[purpose];
  const isDoc = purpose === 'verification_document';
  const shown = preview ?? (current ? { url: current.url ?? '', status: current.status } : null);

  async function handle(file: File) {
    setError(null);
    if (!limits.types.includes(file.type as never)) return setError(catalog.errors.MEDIA_TYPE_NOT_ALLOWED);
    if (file.size > limits.maxBytes) return setError(catalog.errors.MEDIA_TOO_LARGE);
    setProgress(0);
    try {
      const media = await uploadMedia(api(), {
        purpose,
        clubId,
        contentType: file.type as never,
        sizeBytes: file.size,
        put: (u) => xhrPut(u.url, u.method, u.headers, file, setProgress),
      });
      if (media.status === 'failed') {
        setError(media.failureReason ?? catalog.errors.MEDIA_VALIDATION_FAILED);
      } else {
        setPreview({ url: media.url ?? (isDoc ? '' : URL.createObjectURL(file)), status: media.status });
        onUploaded(media);
      }
    } catch (e) {
      setError(e instanceof ApiError ? errorMessage(e) : catalog.failures.network);
    } finally {
      setProgress(null);
      if (input.current) input.current.value = '';
    }
  }

  return (
    <div className="flex flex-col gap-2" data-testid={testId}>
      <span className="text-sm font-semibold">{label}</span>
      {shown && !isDoc ? (
        <div className="relative aspect-[16/9] w-full overflow-hidden rounded-[var(--hb-radius-m)] bg-muted">
          {shown.url ? (
            // eslint-disable-next-line @next/next/no-img-element -- signed, expiring URLs (no image optimizer)
            <img src={shown.url} alt="" className="size-full object-cover" />
          ) : null}
          {shown.status !== 'approved' ? (
            <div className="surface absolute inset-x-2 bottom-2 flex items-center gap-2 rounded-[var(--hb-radius-m)] px-3 py-2 text-sm">
              {shown.status === 'rejected' ? <TriangleAlertIcon className="size-4 text-coral-ink" aria-hidden /> : <LockIcon className="size-4" aria-hidden />}
              {shown.status === 'rejected' ? m.ui.rejectedMedia : m.ui.inReview}
            </div>
          ) : null}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="secondary" onClick={() => input.current?.click()} disabled={progress !== null}>
          {isDoc ? <UploadIcon data-icon="inline-start" aria-hidden /> : <ImageUpIcon data-icon="inline-start" aria-hidden />}
          {progress !== null ? m.ui.uploading : shown && !isDoc ? m.ui.replace : m.ui.chooseFile}
        </Button>
        {isDoc ? (
          <span className="flex items-center gap-1 text-sm text-muted-foreground">
            <LockIcon className="size-4" aria-hidden />
            {m.ui.privateDoc}
          </span>
        ) : null}
      </div>
      {progress !== null ? <Progress value={Math.round(progress * 100)} aria-label={m.ui.uploading} /> : null}
      {error ? (
        <p role="alert" className="text-sm text-coral-ink">
          {error}
        </p>
      ) : null}
      <input
        ref={input}
        type="file"
        className="sr-only"
        tabIndex={-1}
        aria-label={label}
        accept={limits.types.join(',')}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handle(file);
        }}
      />
    </div>
  );
}

// ------------------------------------------------------------------ domain pieces

export function CategoryChip({ category, className }: { category: Pick<S['CategoryView'], 'slug' | 'name'>; className?: string }) {
  const { locale } = useI18n();
  return (
    <span
      className={cn('inline-flex min-h-7 items-center rounded-full px-3 text-xs font-semibold', className)}
      style={{ background: `var(--hb-cat-${category.slug}-bg, var(--hb-grey-soft))`, color: `var(--hb-cat-${category.slug}-ink, var(--hb-grey-ink))` }}
    >
      {categoryName(locale, category.slug, category.name)}
    </span>
  );
}

/**
 * The verified badge. With `explain`, it is a button that says what Hobbi checked (UI-UX plan P1.4).
 * Leave `explain` off inside links (cards), where a nested button isn't allowed.
 */
export function VerifiedMark({ explain = false }: { explain?: boolean }) {
  const { m } = useI18n();
  const mark = (
    <>
      <ShieldCheckIcon className="size-3.5" aria-hidden />
      {m.ui.verified}
    </>
  );
  if (!explain) return <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-accent-text">{mark}</span>;
  return (
    <Popover>
      <PopoverTrigger
        className="inline-flex min-h-6 items-center gap-0.5 border-b border-dashed border-current text-xs font-semibold text-accent-text"
        aria-label={m.trust.whyVerified}
        data-testid="verified-explain"
      >
        {mark}
      </PopoverTrigger>
      <PopoverContent className="flex flex-col gap-2 text-sm" data-testid="verified-explanation">
        <p className="flex items-center gap-1.5 font-semibold">
          <ShieldCheckIcon className="size-4 text-accent-text" aria-hidden />
          {m.trust.verifiedTitle}
        </p>
        <p>{m.trust.verifiedBody}</p>
      </PopoverContent>
    </Popover>
  );
}

/** The brand arch in category colours, used when an activity has no approved cover. */
export function CategoryArt({ slug, seed = 0 }: { slug: string; seed?: number }) {
  const v = seed % 3;
  const x = [70, 210, 120][v] ?? 70;
  return (
    <svg viewBox="0 0 400 260" preserveAspectRatio="xMidYMid slice" aria-hidden className="size-full">
      <rect width="400" height="260" fill={`var(--hb-cat-${slug}-bg, var(--hb-grey-soft))`} />
      <path
        d={`M${x} 300V${60 + v * 20}M${x} ${150 + v * 10}a60 60 0 0 1 120 0V300`}
        fill="none"
        stroke={`var(--hb-cat-${slug}-ink, var(--hb-grey-ink))`}
        strokeOpacity=".85"
        strokeWidth="40"
        strokeLinecap="round"
      />
      <circle cx={x + 128} cy={48 + v * 20} r="16" fill={v === 1 ? 'var(--hb-coral)' : 'var(--hb-yellow)'} />
    </svg>
  );
}

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/**
 * Stitch W01/W02 card: image on top, club · city with Verified, title, when, a hairline, then price
 * and seats. At most five facts (UX law 4). The whole card is one link, so it has no inner button.
 * `status`: the explorer's own state on the next session (a `ParticipationBadge`).
 */
export function ActivityCard({ activity, href, status }: { activity: S['ActivitySummary']; href: string; status?: React.ReactNode }) {
  const f = useFormat();
  const session = activity.nextSession;
  return (
    <Link
      href={href}
      className="group flex flex-col overflow-hidden rounded-[var(--hb-radius-l)] border border-border bg-surface transition-colors hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2"
      data-testid="activity-card"
    >
      <div className="aspect-[16/9] w-full overflow-hidden bg-muted">
        {activity.cover?.url && activity.cover.status === 'approved' ? (
          // eslint-disable-next-line @next/next/no-img-element -- signed, expiring URLs
          <img src={activity.cover.url} alt="" loading="lazy" decoding="async" className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.02]" />
        ) : (
          <CategoryArt slug={activity.category.slug} seed={hash(activity.id)} />
        )}
      </div>
      <div className="flex flex-1 flex-col gap-1 p-4">
        <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          <bdi className="truncate">{activity.club.name}</bdi>
          {activity.location ? (
            <>
              <span aria-hidden>·</span>
              <bdi className="truncate">{activity.location.city}</bdi>
            </>
          ) : null}
          {activity.distanceKm != null ? <span suppressHydrationWarning>· {f.distance(activity.distanceKm)}</span> : null}
          {activity.club.verified ? <VerifiedMark /> : null}
        </span>
        <bdi className="line-clamp-2 text-[17px] leading-6 font-semibold">{activity.title}</bdi>
        {/* Intl output can differ between the server (Node) and the browser (e.g. Safari's AM/PM spacing) on
            server-rendered pages (P01); the browser's own formatting replaces it after hydration. */}
        {session ? (
          <span className="text-sm text-muted-foreground" suppressHydrationWarning>
            {f.sessionTime(session.startsAt, session.timezone)}
          </span>
        ) : null}
        {status ? <span className="mt-1">{status}</span> : null}
        <span aria-hidden className="min-h-2 flex-1" />
        <div className="flex items-baseline gap-2 border-t border-border pt-3">
          <span className="font-semibold" suppressHydrationWarning>
            {f.money(activity.price)}
          </span>
          {session ? (
            <span className={cn('text-xs text-muted-foreground', (session.availableSeats ?? 99) <= 3 && 'font-semibold text-coral-ink')} suppressHydrationWarning>
              {f.seats(session.availableSeats)}
            </span>
          ) : null}
        </div>
      </div>
    </Link>
  );
}

// ------------------------------------------------------------------ agenda (FD-16)

const dayKey = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));

/**
 * E01's agenda (FD-16): activities grouped by the day of their next session, counted in the venue's
 * own time zone. Each activity appears once, at its next session; its page lists the others.
 * `byDay={false}` keeps the API's order as one list, for results sorted by distance.
 */
export function Agenda({ activities, href, status, byDay = true }: { activities: readonly S['ActivitySummary'][]; href: (a: S['ActivitySummary']) => string; status: (a: S['ActivitySummary']) => ReactNode; byDay?: boolean }) {
  const { m, locale } = useI18n();
  // Read once per mount: "Today" and "Tomorrow" are about when the person opened the page.
  const [now] = useState(() => Date.now());
  const groups: { key: string; label: string; items: S['ActivitySummary'][] }[] = [];
  const byKey = new Map<string, (typeof groups)[number]>();
  if (!byDay)
    return (
      <ul className="overflow-hidden rounded-[var(--hb-radius-l)] border border-border bg-surface">
        {activities.map((a) => (
          <li key={a.id} className="border-t border-border first:border-t-0">
            <AgendaRow activity={a} href={href(a)} status={status(a)} />
          </li>
        ))}
      </ul>
    );
  const sorted = [...activities].sort((a, b) => (a.nextSession?.startsAt ?? '9999').localeCompare(b.nextSession?.startsAt ?? '9999'));
  for (const a of sorted) {
    const s = a.nextSession;
    const key = s ? dayKey(s.startsAt, s.timezone) : 'none';
    let g = byKey.get(key);
    if (!g) {
      let label = m.ui.noDate;
      if (s) {
        const today = dayKey(new Date(now).toISOString(), s.timezone);
        const tomorrow = dayKey(new Date(now + 86_400_000).toISOString(), s.timezone);
        label = key === today ? m.ui.today : key === tomorrow ? m.ui.tomorrow : new Intl.DateTimeFormat(intlLocale(locale), { weekday: 'long', day: 'numeric', month: 'long', timeZone: s.timezone }).format(new Date(s.startsAt));
      }
      g = { key, label, items: [] };
      byKey.set(key, g);
      groups.push(g);
    }
    g.items.push(a);
  }
  return (
    <div className="flex flex-col gap-6">
      {groups.map((g) => (
        <section key={g.key} className="flex flex-col gap-2" aria-labelledby={`day-${g.key}`}>
          <h3 id={`day-${g.key}`} className="text-base font-semibold" suppressHydrationWarning>
            {g.label}
          </h3>
          <ul className="overflow-hidden rounded-[var(--hb-radius-l)] border border-border bg-surface">
            {g.items.map((a) => (
              <li key={a.id} className="border-t border-border first:border-t-0">
                <AgendaRow activity={a} href={href(a)} status={status(a)} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** One agenda row: the whole row opens the activity, and ends with a chevron (UX: row links). */
export function AgendaRow({ activity, href, status }: { activity: S['ActivitySummary']; href: string; status?: ReactNode }) {
  const f = useFormat();
  const s = activity.nextSession;
  const few = (s?.availableSeats ?? 99) <= 3;
  return (
    <Link href={href} className="flex min-h-19 items-center gap-3 px-4 py-3 transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2" data-testid="activity-card">
      <span className="min-w-12 shrink-0 font-semibold whitespace-nowrap tabular-nums" suppressHydrationWarning>
        {s ? f.sessionTime(s.startsAt, s.timezone, { hour: '2-digit', minute: '2-digit' }) : null}
      </span>
      <span className="hidden size-14 shrink-0 overflow-hidden rounded-[var(--hb-radius-m)] bg-muted sm:block">
        {activity.cover?.url && activity.cover.status === 'approved' ? (
          // eslint-disable-next-line @next/next/no-img-element -- signed, expiring URLs
          <img src={activity.cover.url} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
        ) : (
          <CategoryArt slug={activity.category.slug} seed={hash(activity.id)} />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <bdi className="truncate font-semibold">{activity.title}</bdi>
        <span className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
          <bdi className="truncate">{activity.club.name}</bdi>
          {activity.club.verified ? <VerifiedMark /> : null}
        </span>
        <span className="flex items-center gap-3 text-sm md:hidden" suppressHydrationWarning>
          <span className="font-semibold">{f.money(activity.price)}</span>
          {s ? <span className={cn('text-muted-foreground', few && 'font-semibold text-foreground')}>{f.seats(s.availableSeats)}</span> : null}
        </span>
      </span>
      {activity.location ? <bdi className="hidden w-28 shrink-0 truncate text-sm text-muted-foreground md:block">{activity.location.city}</bdi> : null}
      <span className="hidden w-16 shrink-0 font-semibold md:block" suppressHydrationWarning>
        {f.money(activity.price)}
      </span>
      <span className={cn('hidden w-28 shrink-0 text-sm text-muted-foreground md:block', few && 'font-semibold text-foreground')} suppressHydrationWarning>
        {s ? f.seats(s.availableSeats) : null}
      </span>
      {status ? <span className="shrink-0">{status}</span> : null}
      <ChevronRightIcon className="size-5 shrink-0 text-muted-foreground rtl:-scale-x-100" aria-hidden />
    </Link>
  );
}

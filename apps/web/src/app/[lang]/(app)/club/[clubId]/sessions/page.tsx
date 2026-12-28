'use client';

import { apiKey, unwrap, type components } from '@hobbi/api-client';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import Link from 'next/link';
import { useParams, usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { cn } from 'cn';
import { EmptyBlock, ListSkeleton, Page, PageHeader, useFormat } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { StatusBadge } from '@/components/status-badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

type ClubSession = components['schemas']['ClubSessionView'];
function startOfDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

/** Local midnight `n` calendar days later. Adding 24 h drifts off midnight across a DST change (Lebanon has one). */
function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

/**
 * C27 (UI-UX plan P3.4): seven days of sessions across every activity, with live bookings, check-ins,
 * pending requests and the waitlist (`activities.listClubSessions`). Columns on wide screens, a list by
 * day on narrow ones. The start day lives in the URL (`?from=YYYY-MM-DD`).
 */
export default function ClubSessionsPage() {
  const { clubId } = useParams<{ clubId: string }>();
  const { m, f, locale } = useI18n();
  const c = m.clubSessions;
  const fmt = useFormat();
  const router = useRouter();
  const pathname = usePathname();
  const fromParam = useSearchParams().get('from');
  const [today] = useState(() => startOfDay(new Date()));
  const parsed = fromParam && /^\d{4}-\d{2}-\d{2}$/.test(fromParam) ? new Date(`${fromParam}T00:00:00`) : null;
  const start = parsed && !Number.isNaN(parsed.getTime()) ? parsed : today;
  const end = addDays(start, 7);
  const query = { from: start.toISOString(), to: end.toISOString(), limit: 100 };
  const sessions = useQuery({
    queryKey: apiKey('/v1/clubs/{clubId}/sessions', { path: { clubId }, query }),
    queryFn: () => unwrap(api().GET('/v1/clubs/{clubId}/sessions', { params: { path: { clubId }, query } })),
    refetchInterval: 60_000,
  });
  const go = (d: Date) => {
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    router.replace(`${pathname}?from=${iso}`, { scroll: false });
  };
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const dayLabel = (d: Date) => fmt.date(d.toISOString(), { weekday: 'short', day: 'numeric', month: 'short' });
  const list = sessions.data?.data ?? [];
  const byDay = (d: Date) => list.filter((s) => startOfDay(new Date(s.startsAt)).getTime() === d.getTime());

  return (
    <Page wide>
      <PageHeader title={c.title} lead={c.lead} />
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="icon" aria-label={c.prev} onClick={() => go(addDays(start, -7))} data-testid="sessions-prev">
          <ChevronLeftIcon className="rtl:-scale-x-100" aria-hidden />
        </Button>
        <Button variant="secondary" size="icon" aria-label={c.next} onClick={() => go(end)} data-testid="sessions-next">
          <ChevronRightIcon className="rtl:-scale-x-100" aria-hidden />
        </Button>
        <Button variant="ghost" onClick={() => go(today)} disabled={start.getTime() === today.getTime()}>
          {c.today}
        </Button>
        <span className="font-semibold" aria-live="polite" data-testid="sessions-range">
          {f(c.range, { from: dayLabel(start), to: dayLabel(addDays(end, -1)) })}
        </span>
      </div>
      {sessions.isPending ? (
        <ListSkeleton />
      ) : sessions.isError ? (
        <ErrorState error={sessions.error} onRetry={() => void sessions.refetch()} />
      ) : list.length === 0 ? (
        <EmptyBlock
          title={c.empty}
          body={c.emptyBody}
          action={
            <Link href={`/${locale}/club/${clubId}/activities`} className={buttonVariants({ variant: 'secondary' })}>
              {c.schedule}
            </Link>
          }
        />
      ) : (
        <ol className="grid gap-4 xl:grid-cols-7 xl:gap-2">
          {days.map((d) => {
            const items = byDay(d);
            const isToday = d.getTime() === today.getTime();
            return (
              <li key={d.toISOString()} className="flex min-w-0 flex-col gap-2" data-testid="sessions-day">
                <h2 className={cn('text-sm font-semibold', isToday ? 'text-accent-text' : 'text-muted-foreground')}>
                  {dayLabel(d)}
                  {isToday ? <span className="sr-only"> ({c.today})</span> : null}
                </h2>
                {items.length === 0 ? (
                  <p className="text-sm text-muted-foreground xl:rounded-[var(--hb-radius-m)] xl:border xl:border-dashed xl:border-border xl:p-3">{c.noneDay}</p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {items.map((s) => (
                      <SessionCard key={s.id} s={s} href={`/${locale}/club/${clubId}/sessions/${s.id}`} />
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </Page>
  );
}

function SessionCard({ s, href }: { s: ClubSession; href: string }) {
  const { m, f } = useI18n();
  const c = m.clubSessions;
  const fmt = useFormat();
  const booked = s.capacity - s.availableSeats;
  const cancelled = s.status === 'cancelled';
  return (
    <li>
      <Link
        href={href}
        className={cn('flex flex-col gap-1.5 rounded-[var(--hb-radius-m)] border border-border bg-card p-3 text-sm transition-colors hover:bg-muted/50', cancelled && 'opacity-70')}
        data-testid="club-session"
      >
        <span className="font-semibold tabular-nums">{fmt.sessionTime(s.startsAt, s.timezone, { hour: '2-digit', minute: '2-digit' })}</span>
        <bdi className="font-medium">{s.activity.title}</bdi>
        {cancelled ? (
          <span className="text-muted-foreground">{c.cancelled}</span>
        ) : (
          <>
            <span>{f(c.booked, { n: fmt.number(booked), cap: fmt.number(s.capacity) })}</span>
            <Progress value={s.capacity ? (booked / s.capacity) * 100 : 0} aria-label={f(c.booked, { n: fmt.number(booked), cap: fmt.number(s.capacity) })} className="h-1.5" />
            <span className="text-muted-foreground">{f(c.checkedIn, { n: fmt.number(s.counts.checkedIn) })}</span>
            {s.counts.pending ? (
              <span className="flex flex-wrap items-center gap-1">
                <StatusBadge domain="booking" status="pending" />
                <span>{fmt.number(s.counts.pending)}</span>
              </span>
            ) : null}
            {s.counts.waitlist ? <span className="text-muted-foreground">{f(c.waitlist, { n: fmt.number(s.counts.waitlist) })}</span> : null}
          </>
        )}
      </Link>
    </li>
  );
}

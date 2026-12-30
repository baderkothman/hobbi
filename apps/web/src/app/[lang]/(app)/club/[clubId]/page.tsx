'use client';

import { apiKey, unwrap, type components } from '@hobbi/api-client';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2Icon, CircleIcon, ChevronRightIcon, PlusIcon, UsersIcon } from 'lucide-react';
import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ConfirmButton, EmptyBlock, Page, PageHeader, QueryView, useFormat } from '@/components/kit';
import { AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { StatusBadge } from '@/components/status-badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button, buttonVariants } from '@/components/ui/button';
import { can, useClub, useClubActivities, useClubBookings, useDashboard } from '@/features/club/hooks';
import { ClubOverview } from '@/features/club/overview';
import { useBookingDecisions } from '@/features/club/use-booking-decisions';

type Booking = components['schemas']['BookingView'];
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

/**
 * C03. Verification and subscription are separate badges (BR-CLB-5). The pending figure comes from
 * the request list (G-04: the dashboard has no booking counts; lists have no totals, so a full page
 * shows "20+").
 */
export default function ClubDashboardPage() {
  const { clubId } = useParams<{ clubId: string }>();
  const { m, locale } = useI18n();
  const f = useFormat();
  const club = useClub(clubId);
  const dashboard = useDashboard(clubId);
  const pending = useClubBookings(clubId, { status: 'pending' });
  const published = useClubActivities(clubId, 'published');
  const drafts = useClubActivities(clubId, 'draft');
  const base = `/${locale}/club/${clubId}`;

  return (
    <Page wide>
      <QueryView query={dashboard}>
        {(d) => {
          const verified = d.verificationStatus === 'verified';
          const hasLocation = d.counts.locations > 0;
          const hasActivity = (published.data?.pages[0]?.data.length ?? 0) + (drafts.data?.pages[0]?.data.length ?? 0) > 0;
          const hasPublished = (published.data?.pages[0]?.data.length ?? 0) > 0;
          const steps = [
            { done: verified, label: verified ? m.clubHome.stepVerifyDone : m.clubHome.stepVerify, href: `${base}/verification`, show: can(club.data, 'owner') || verified },
            { done: hasLocation, label: m.clubHome.stepLocation, href: `${base}/locations`, show: true },
            { done: hasActivity, label: m.clubHome.stepActivity, href: `${base}/activities/new`, show: true },
            { done: hasPublished, label: m.clubHome.stepPublish, href: `${base}/activities`, show: true },
          ].filter((s) => s.show);
          const pendingRows = pending.data?.pages[0]?.data ?? [];
          const pendingCount = pending.hasNextPage ? m.clubHome.requestsMore : f.number(pendingRows.length);
          return (
            <>
              <PageHeader
                title={m.clubHome.title}
                actions={
                  can(club.data, 'activities.manage') ? (
                    <Link href={`${base}/activities/new`} className={buttonVariants()}>
                      <PlusIcon data-icon="inline-start" aria-hidden />
                      {m.activities.new}
                    </Link>
                  ) : null
                }
              />
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-muted-foreground">{m.clubHome.verification}</span>
                <StatusBadge domain="verification" status={d.verificationStatus} />
                {d.subscription ? (
                  <>
                    <span className="ms-2 text-muted-foreground">{m.clubHome.subscription}</span>
                    <StatusBadge domain="subscription" status={d.subscription.status} />
                  </>
                ) : null}
              </div>
              {!steps.every((s) => s.done) ? (
                <Card data-testid="club-setup">
                  <CardHeader>
                    <CardTitle>{m.clubHome.setup}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <ol className="flex flex-col gap-1">
                      {steps.map((s) => (
                        <li key={s.label}>
                          <Link href={s.href} className="flex min-h-11 items-center gap-3 rounded-[var(--hb-radius-m)] px-2 hover:bg-muted">
                            {s.done ? <CheckCircle2Icon className="size-5 text-accent-text" aria-hidden /> : <CircleIcon className="size-5 text-muted-foreground" aria-hidden />}
                            <span className={s.done ? 'text-muted-foreground line-through' : 'font-medium'}>{s.label}</span>
                            <ChevronRightIcon className="ms-auto size-4 rtl:-scale-x-100" aria-hidden />
                          </Link>
                        </li>
                      ))}
                    </ol>
                  </CardContent>
                </Card>
              ) : null}
              {/* Today and the decisions first (FD-16): what the club acts on now, then the month. */}
              {can(club.data, 'bookings.manage') ? (
                <div className="grid items-start gap-4 lg:grid-cols-2">
                  <TodayCard clubId={clubId} base={base} />
                  <DecisionsCard base={base} rows={pendingRows.slice(0, 4)} loading={pending.isPending} count={pendingCount} />
                </div>
              ) : null}
              {/* Analytics need an active subscription (Q-07); the dashboard reports it to owners. */}
              {can(club.data, 'analytics.view') && d.subscription?.status === 'active' ? <ClubOverview clubId={clubId} /> : null}
            </>
          );
        }}
      </QueryView>
    </Page>
  );
}

/** Stitch C03 "Needs your decision": the oldest pending requests, decided in place, with a link to C10. */
function DecisionsCard({ base, rows, loading, count }: { base: string; rows: Booking[]; loading: boolean; count: string }) {
  const { m } = useI18n();
  const fmt = useFormat();
  const { approve, reject } = useBookingDecisions();
  return (
    <Card className="gap-0 py-0" data-testid="club-decisions">
      <CardHeader className="flex flex-row items-center justify-between gap-2 border-b border-border py-4">
        <CardTitle className="flex items-center gap-2">
          {m.clubHome.decide}
          <span className="rounded-full bg-muted px-2 py-0.5 text-sm tabular-nums" data-testid="pending-count">
            {loading ? '…' : count}
          </span>
        </CardTitle>
        <Link href={`${base}/bookings`} className="text-sm font-semibold text-accent-text underline-offset-4 hover:underline">
          {m.ui.viewAll}
        </Link>
      </CardHeader>
      {rows.length === 0 && !loading ? (
        <CardContent className="py-4">
          <EmptyBlock title={m.clubHome.noRequests} body={m.clubHome.noRequestsBody} />
        </CardContent>
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-3 px-6 py-4" data-testid="decision-row">
              <div className="flex min-w-0 flex-1 flex-col">
                <bdi className="truncate font-semibold">{b.explorer?.displayName}</bdi>
                <bdi className="truncate text-sm text-muted-foreground">{b.activity.title}</bdi>
                <span className="text-xs text-muted-foreground">{fmt.sessionRange(b.session.startsAt, b.session.endsAt, b.session.timezone)}</span>
              </div>
              <div className="flex gap-2">
                <Button size="sm" onClick={() => approve.mutate(b)} disabled={approve.isPending && approve.variables?.id === b.id} aria-label={`${m.requests.approve}: ${b.explorer?.displayName ?? ''}`}>
                  {m.requests.approve}
                </Button>
                <ConfirmButton
                  trigger={
                    <AlertDialogTrigger asChild>
                      <Button size="sm" variant="outline" aria-label={`${m.requests.reject}: ${b.explorer?.displayName ?? ''}`}>
                        {m.requests.reject}
                      </Button>
                    </AlertDialogTrigger>
                  }
                  title={m.requests.rejectTitle}
                  body={m.requests.rejectBody}
                  confirmLabel={m.requests.reject}
                  reasonLabel={m.requests.reason}
                  onConfirm={(reason) => reject.mutate({ b, reason })}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Today's sessions first (UI-UX plan P3.2 on web): fill, check-ins and pending requests per session. */
function TodayCard({ clubId, base }: { clubId: string; base: string }) {
  const { m, f } = useI18n();
  const c = m.clubSessions;
  const fmt = useFormat();
  const [range] = useState(() => {
    const from = new Date();
    from.setHours(0, 0, 0, 0);
    const to = new Date(from);
    to.setDate(to.getDate() + 1); // the next local midnight, also on a DST day
    return { from: from.toISOString(), to: to.toISOString(), limit: 20 };
  });
  const today = useQuery({
    queryKey: apiKey('/v1/clubs/{clubId}/sessions', { path: { clubId }, query: range }),
    queryFn: () => unwrap(api().GET('/v1/clubs/{clubId}/sessions', { params: { path: { clubId }, query: range } })),
    refetchInterval: 60_000,
  });
  const items = today.data?.data ?? [];
  return (
    <Card className="gap-0 py-0" data-testid="club-today">
      <CardHeader className="flex flex-row items-center justify-between gap-2 border-b border-border py-4">
        <CardTitle>{c.today}</CardTitle>
        <Link href={`${base}/sessions`} className="text-sm font-semibold text-accent-text underline-offset-4 hover:underline">
          {c.title}
        </Link>
      </CardHeader>
      {today.isPending ? (
        <p className="px-6 py-4 text-sm text-muted-foreground">…</p>
      ) : items.length === 0 ? (
        <p className="px-6 py-4 text-sm text-muted-foreground">{c.noneDay}</p>
      ) : (
        <ul className="divide-y divide-border">
          {items.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-3 px-6 py-4">
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-xs font-medium text-muted-foreground tabular-nums">
                  {fmt.sessionTime(s.startsAt, s.timezone, { hour: '2-digit', minute: '2-digit' })} – {fmt.sessionTime(s.endsAt, s.timezone, { hour: '2-digit', minute: '2-digit' })}
                </span>
                <bdi className="truncate font-semibold">{s.activity.title}</bdi>
                {s.status === 'cancelled' ? (
                  <span className="text-sm text-muted-foreground">{c.cancelled}</span>
                ) : (
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                    <span className="flex items-center gap-1">
                      <UsersIcon className="size-3.5" aria-hidden />
                      {f(c.booked, { n: fmt.number(s.capacity - s.availableSeats), cap: fmt.number(s.capacity) })}
                    </span>
                    <span>{f(c.checkedIn, { n: fmt.number(s.counts.checkedIn) })}</span>
                    {s.counts.pending ? <StatusBadge domain="booking" status="pending" /> : null}
                  </span>
                )}
              </div>
              <Link href={`${base}/sessions/${s.id}`} className={buttonVariants({ size: 'sm', variant: 'outline' })}>
                {m.clubHome.openRoster}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

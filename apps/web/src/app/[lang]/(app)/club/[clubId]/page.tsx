'use client';

import { CheckCircle2Icon, CircleIcon, ChevronRightIcon } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { EmptyBlock, Page, PageHeader, QueryView, useFormat } from '@/components/kit';
import { StatusBadge } from '@/components/status-badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { buttonVariants } from '@/components/ui/button';
import { can, useClub, useClubActivities, useClubBookings, useDashboard } from '@/features/club/hooks';
import { ClubOverview } from '@/features/club/overview';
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
              <PageHeader title={<bdi>{d.club.name}</bdi>} />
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
              {/* Analytics need an active subscription (Q-07); the dashboard reports it to owners. */}
              {can(club.data, 'analytics.view') && d.subscription?.status === 'active' ? <ClubOverview clubId={clubId} /> : null}
              <div className="grid gap-4 md:grid-cols-2">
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
                {can(club.data, 'bookings.manage') ? (
                  <Card>
                    <CardHeader>
                      <CardTitle className="flex items-center justify-between gap-2">
                        {m.clubHome.requestsWaiting}
                        <span className="text-3xl font-bold tabular-nums" data-testid="pending-count">
                          {pending.isPending ? '…' : pendingCount}
                        </span>
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      {pendingRows.length === 0 && !pending.isPending ? (
                        <EmptyBlock title={m.clubHome.noRequests} body={m.clubHome.noRequestsBody} />
                      ) : (
                        <Link href={`${base}/bookings`} className={buttonVariants()}>
                          {m.clubHome.reviewRequests}
                        </Link>
                      )}
                    </CardContent>
                  </Card>
                ) : null}
              </div>
            </>
          );
        }}
      </QueryView>
    </Page>
  );
}

'use client';

import { apiKey, unwrap, type components } from '@hobbi/api-client';
import { useQuery } from '@tanstack/react-query';
import { ListSkeleton, Page, PageHeader, QueryView, useFormat } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Section, Stat, useUrlFilters } from '@/features/admin/ui';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

type Day = components['schemas']['PlatformStats']['days'][number];
type Totals = components['schemas']['AdminDashboard']['totals'];
const TOTALS: (keyof Totals)[] = [
  'explorers',
  'clubAccounts',
  'suspendedUsers',
  'clubs',
  'verifiedClubs',
  'suspendedClubs',
  'publishedActivities',
  'upcomingSessions',
  'bookingsLast30Days',
  'visiblePosts',
  'liveStories',
  'activeReviews',
  'campaignsSentLast30Days',
  'campaignsSending',
];
const DAY_KEYS = ['newExplorers', 'newClubAccounts', 'newClubs', 'bookingsRequested', 'bookingsApproved', 'messagesSent', 'reportsFiled', 'reviewsPosted'] as const;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const utcDay = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);

/** AD01: the queues that need someone (each opens its queue), platform totals, and daily counts in UTC (last 30 days by default). */
export default function AdminDashboard() {
  const { m, f, locale } = useI18n();
  const fmt = useFormat();
  const filters = useUrlFilters();
  const fromParam = filters.get('from');
  const toParam = filters.get('to');
  const to = toParam && DATE.test(toParam) ? toParam : utcDay(0);
  const from = fromParam && DATE.test(fromParam) ? fromParam : utcDay(-29);
  const dashboard = useQuery({ queryKey: apiKey('/v1/admin/dashboard'), queryFn: () => unwrap(api().GET('/v1/admin/dashboard')) });
  const stats = useQuery({
    queryKey: apiKey('/v1/admin/stats', { query: { from, to } }),
    queryFn: () => unwrap(api().GET('/v1/admin/stats', { params: { query: { from, to } } })),
  });
  const base = `/${locale}/admin`;

  return (
    <Page wide>
      <PageHeader title={m.admin.dashboardTitle} lead={m.admin.dashboardLead} />
      <QueryView query={dashboard}>
        {(d) => (
          <>
            <Section title={m.admin.queues} testId="admin-queues">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Stat label={m.admin.queueReports} value={fmt.number(d.queues.reports)} href={`${base}/reports`} testId="admin-queue-reports" />
                <Stat label={m.admin.queueModerationOpen} value={fmt.number(d.queues.moderationOpen)} href={`${base}/moderation`} testId="admin-queue-moderation" />
                <Stat label={m.admin.queueModerationEscalated} value={fmt.number(d.queues.moderationEscalated)} href={`${base}/moderation?status=escalated`} />
                <Stat label={m.admin.queueVerification} value={fmt.number(d.queues.verificationRequests)} href={`${base}/verification`} testId="admin-queue-verification" />
              </div>
            </Section>
            <Section title={m.admin.totals} testId="admin-totals">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                {TOTALS.map((k) => (
                  <Stat key={k} label={m.admin.totalLabels[k]} value={fmt.number(d.totals[k])} testId={`admin-total-${k}`} />
                ))}
              </div>
              <p className="text-sm text-muted-foreground">{f(m.admin.generatedAt, { time: fmt.date(d.generatedAt) })}</p>
            </Section>
          </>
        )}
      </QueryView>
      <Section title={m.admin.daily} testId="admin-daily">
        <div className="flex flex-wrap items-end gap-3">
          <Field className="w-44">
            <FieldLabel htmlFor="stats-from">{m.admin.from}</FieldLabel>
            <Input id="stats-from" type="date" value={from} max={to} onChange={(e) => DATE.test(e.target.value) && filters.set({ from: e.target.value })} />
          </Field>
          <Field className="w-44">
            <FieldLabel htmlFor="stats-to">{m.admin.to}</FieldLabel>
            <Input id="stats-to" type="date" value={to} min={from} onChange={(e) => DATE.test(e.target.value) && filters.set({ to: e.target.value })} />
          </Field>
          <span className="pb-2 text-sm text-muted-foreground">{m.admin.range}</span>
        </div>
        {stats.isPending ? (
          <ListSkeleton rows={3} />
        ) : stats.isError ? (
          <ErrorState error={stats.error} onRetry={() => void stats.refetch()} />
        ) : (
          <DailyTable days={stats.data.days} />
        )}
      </Section>
    </Page>
  );
}

function DailyTable({ days }: { days: Day[] }) {
  const { m } = useI18n();
  const fmt = useFormat();
  const sum = (k: (typeof DAY_KEYS)[number]) => days.reduce((n, d) => n + d[k], 0);
  // Newest day first; the totals row sums the whole range.
  const rows = [...days].reverse();
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-sm" data-testid="admin-stats">
        <thead>
          <tr className="border-b border-border text-start text-muted-foreground">
            <th scope="col" className="p-2 text-start font-medium">
              {m.admin.day}
            </th>
            {DAY_KEYS.map((k) => (
              <th key={k} scope="col" className="p-2 text-end font-medium">
                {m.admin.dayLabels[k]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr className="border-b border-border font-semibold" data-testid="admin-stats-total">
            <th scope="row" className="p-2 text-start">
              {m.admin.total}
            </th>
            {DAY_KEYS.map((k) => (
              <td key={k} className="p-2 text-end tabular-nums" data-key={k}>
                {fmt.number(sum(k))}
              </td>
            ))}
          </tr>
          {rows.map((d) => (
            <tr key={d.date} className="border-b border-border/60">
              <th scope="row" className="p-2 text-start font-normal">
                {fmt.date(`${d.date}T00:00:00Z`, { dateStyle: 'medium', timeZone: 'UTC' })}
              </th>
              {DAY_KEYS.map((k) => (
                <td key={k} className="p-2 text-end tabular-nums">
                  {fmt.number(d[k])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

'use client';

import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { ListSkeleton, LoadMore, Page, PageHeader, QueryView, useFormat } from '@/components/kit';
import { Section, Stat } from '@/features/admin/ui';
import { DateRange, useDateRange } from '@/features/club/date-range';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

const BOOKING_KEYS = ['requested', 'approved', 'rejected', 'cancelledByExplorer', 'cancelledByClub', 'cancelledBySystem', 'expired'] as const;

/**
 * C22: counts for the club over whole UTC days (Q-58): overview tiles, participants, bookings by day
 * and per activity. Rates are shown as percentages; an empty range says so.
 */
export default function Analytics() {
  const { clubId } = useParams<{ clubId: string }>();
  const { m, f } = useI18n();
  const fmt = useFormat();
  const [range, setRange] = useDateRange();
  const params = { path: { clubId }, query: range };
  const overview = useQuery({
    queryKey: apiKey('/v1/clubs/{clubId}/analytics/overview', params),
    queryFn: () => unwrap(api().GET('/v1/clubs/{clubId}/analytics/overview', { params })),
  });
  const participants = useQuery({
    queryKey: apiKey('/v1/clubs/{clubId}/analytics/participants', params),
    queryFn: () => unwrap(api().GET('/v1/clubs/{clubId}/analytics/participants', { params })),
  });
  const bookings = useQuery({
    queryKey: apiKey('/v1/clubs/{clubId}/analytics/bookings', params),
    queryFn: () => unwrap(api().GET('/v1/clubs/{clubId}/analytics/bookings', { params })),
  });
  const activities = useInfiniteQuery({
    queryKey: apiKey('/v1/clubs/{clubId}/analytics/activities', params),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/clubs/{clubId}/analytics/activities', { params: { ...params, query: { ...range, cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
  });
  const pct = (r: number | null | undefined) => (r == null ? '–' : new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 0 }).format(r));
  const activityList = flattenPages(activities.data?.pages);
  const bookingDays = (bookings.data?.days ?? []).filter((d) => BOOKING_KEYS.some((k) => d[k] > 0)).reverse();

  return (
    <Page wide>
      <PageHeader title={m.clubGrow.analyticsTitle} lead={m.clubGrow.analyticsLead} />
      <DateRange value={range} onChange={setRange} />
      <QueryView query={overview}>
        {(o) => (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="analytics-overview">
            <Stat label={m.clubGrow.requested} value={fmt.number(o.bookings.requested)} testId="analytics-requested" />
            <Stat label={m.clubGrow.approved} value={fmt.number(o.bookings.approved)} testId="analytics-approved" />
            <Stat label={m.clubGrow.fillRate} value={pct(o.sessions.fillRate)} />
            <Stat label={m.clubGrow.attendanceRate} value={pct(o.attendance.rate)} />
            <Stat label={m.clubGrow.scheduledSessions} value={fmt.number(o.sessions.scheduled)} />
            <Stat label={m.clubGrow.followers} value={fmt.number(o.followers.total)} testId="analytics-followers" />
            <Stat label={m.clubGrow.members} value={fmt.number(o.members)} />
            <Stat label={m.clubGrow.averageRating} value={o.reviews.average != null ? `${fmt.number(o.reviews.average)} (${fmt.number(o.reviews.count)})` : '–'} />
          </div>
        )}
      </QueryView>
      {participants.data ? (
        <Section title={m.clubGrow.participants} testId="analytics-participants">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label={m.clubGrow.unique} value={fmt.number(participants.data.unique)} />
            <Stat label={m.clubGrow.newParticipants} value={fmt.number(participants.data.new)} />
            <Stat label={m.clubGrow.returning} value={fmt.number(participants.data.returning)} />
            <Stat label={m.clubGrow.repeat} value={fmt.number(participants.data.repeat)} />
          </div>
        </Section>
      ) : null}
      <Section title={m.clubGrow.byDay} testId="analytics-days">
        {bookings.isPending ? (
          <ListSkeleton rows={2} />
        ) : bookingDays.length === 0 ? (
          <p className="text-sm text-muted-foreground">{m.clubGrow.noData}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th scope="col" className="p-2 text-start font-medium">
                    {m.admin.day}
                  </th>
                  {BOOKING_KEYS.map((k) => (
                    <th key={k} scope="col" className="p-2 text-end font-medium">
                      {m.clubGrow[k]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {bookingDays.map((d) => (
                  <tr key={d.date} className="border-b border-border/60">
                    <th scope="row" className="p-2 text-start font-normal">
                      {fmt.date(`${d.date}T00:00:00Z`, { dateStyle: 'medium', timeZone: 'UTC' })}
                    </th>
                    {BOOKING_KEYS.map((k) => (
                      <td key={k} className="p-2 text-end tabular-nums">
                        {fmt.number(d[k])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
      <Section title={m.clubGrow.byActivity} testId="analytics-activities">
        {activities.isPending ? (
          <ListSkeleton rows={2} />
        ) : activityList.length === 0 ? (
          <p className="text-sm text-muted-foreground">{m.clubGrow.noData}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {activityList.map((a) => (
              <li key={a.activityId} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border/60 py-2" data-testid="analytics-activity">
                <bdi className="min-w-40 flex-1 font-medium">{a.title}</bdi>
                <span className="text-sm">{f(m.clubGrow.seatsFilled, { filled: fmt.number(a.seatsFilled), seats: fmt.number(a.seats) })}</span>
                <span className="text-sm">
                  {m.clubGrow.fillRate}: {pct(a.fillRate)}
                </span>
                <span className="text-sm text-muted-foreground">
                  {m.clubGrow.reviews}: {fmt.number(a.reviewCount)}
                  {a.averageRating != null ? ` · ${fmt.number(a.averageRating)}` : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
        <LoadMore query={activities} />
      </Section>
    </Page>
  );
}

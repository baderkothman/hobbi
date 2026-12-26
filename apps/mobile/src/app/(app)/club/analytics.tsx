import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { View } from 'react-native';
import { LoadMore, QueryState } from '@/components/kit';
import { Card, Screen, Segmented, Text } from '@/components/ui';
import { useMyClub } from '@/features/club';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';

type Range = 'd7' | 'd30' | 'd90';
const LENGTH: Record<Range, number> = { d7: 7, d30: 30, d90: 90 };
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

/** C22 on native: overview tiles and per-activity counts for the last 7, 30 or 90 UTC days (Q-58). */
export default function Analytics() {
  const { m, f } = useI18n();
  const fmt = useFormat();
  const clubId = useMyClub().club?.id ?? '';
  const [range, setRange] = useState<Range>('d30');
  const query = { from: day(-(LENGTH[range] - 1)), to: day(0) };
  const params = { path: { clubId }, query };
  const overview = useQuery({ queryKey: apiKey('/v1/clubs/{clubId}/analytics/overview', params), queryFn: () => unwrap(api.GET('/v1/clubs/{clubId}/analytics/overview', { params })), enabled: !!clubId });
  const activities = useInfiniteQuery({
    queryKey: apiKey('/v1/clubs/{clubId}/analytics/activities', params),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/clubs/{clubId}/analytics/activities', { params: { ...params, query: { ...query, cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
    enabled: !!clubId,
  });
  const pct = (r: number | null | undefined) => (r == null ? '–' : `${Math.round(r * 100)}%`);
  const list = flattenPages(activities.data?.pages);
  return (
    <Screen>
      <Segmented<Range> label={m.clubManage.analytics} value={range} options={(['d7', 'd30', 'd90'] as const).map((r) => ({ value: r, label: m.clubManage.days[r] }))} onChange={setRange} />
      <QueryState query={overview}>
        {(o) => (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {(
              [
                [m.clubManage.requested, fmt.number(o.bookings.requested), 'analytics-requested'],
                [m.clubManage.approved, fmt.number(o.bookings.approved), 'analytics-approved'],
                [m.clubManage.fillRate, pct(o.sessions.fillRate), 'analytics-fill'],
                [m.clubManage.attendanceRate, pct(o.attendance.rate), 'analytics-attendance'],
                [m.clubManage.participants, fmt.number(o.participants.unique), 'analytics-participants'],
                [m.clubManage.followers, fmt.number(o.followers.total), 'analytics-followers'],
                [m.clubManage.members, fmt.number(o.members), 'analytics-members'],
              ] as const
            ).map(([label, value, id]) => (
              <Card key={id} style={{ width: '47%', gap: 2 }} testID={id}>
                <Text size="s" tone="muted">
                  {label}
                </Text>
                <Text size="xl" weight="semibold">
                  {value}
                </Text>
              </Card>
            ))}
          </View>
        )}
      </QueryState>
      <Text weight="semibold" size="l" accessibilityRole="header">
        {m.clubManage.byActivity}
      </Text>
      {activities.isSuccess && list.length === 0 ? (
        <Text tone="muted">{m.clubManage.noData}</Text>
      ) : (
        list.map((a) => (
          <Card key={a.activityId} testID="analytics-activity" style={{ gap: 2 }}>
            <Text weight="medium">{a.title}</Text>
            <Text size="s" tone="muted">
              {`${f(m.clubManage.seatsFilled, { filled: fmt.number(a.seatsFilled), seats: fmt.number(a.seats) })} · ${m.clubManage.fillRate} ${pct(a.fillRate)}`}
            </Text>
          </Card>
        ))
      )}
      <LoadMore query={activities} />
    </Screen>
  );
}

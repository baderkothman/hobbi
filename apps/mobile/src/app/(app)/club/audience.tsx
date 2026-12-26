import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { View } from 'react-native';
import { Empty, LoadMore } from '@/components/kit';
import { Card, Screen, Text } from '@/components/ui';
import { useDashboard, useMyClub } from '@/features/club';
import { PersonRow } from '@/features/social';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

/** C17 on native: follower counts (last 30 days) and the followers, newest first. */
export default function Audience() {
  const { m } = useI18n();
  const fmt = useFormat();
  const clubId = useMyClub().club?.id ?? '';
  const params = { path: { clubId } };
  const dashboard = useDashboard(clubId || undefined);
  const range = { from: day(-29), to: day(0) };
  const stats = useQuery({
    queryKey: apiKey('/v1/clubs/{clubId}/analytics/followers', { ...params, query: range }),
    queryFn: () => unwrap(api.GET('/v1/clubs/{clubId}/analytics/followers', { params: { ...params, query: range } })),
    // Analytics need an active subscription (Q-07). Owners see it on the dashboard; managers can't, so they try.
    enabled: !!clubId && dashboard.isSuccess && (dashboard.data.subscription ? dashboard.data.subscription.status === 'active' : true),
    retry: false,
  });
  const followers = useInfiniteQuery({
    queryKey: apiKey('/v1/clubs/{clubId}/followers', params),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/clubs/{clubId}/followers', { params: { ...params, query: { cursor: pageParam, limit: 50 } } })),
    getNextPageParam: nextCursor,
    enabled: !!clubId,
  });
  const list = flattenPages(followers.data?.pages);
  return (
    <Screen>
      {stats.data ? (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {[
            [m.clubManage.followers, stats.data.total, 'audience-total'],
            [m.clubManage.muted, stats.data.muted, 'audience-muted'],
            [m.clubManage.newFollowers, stats.data.newInRange, 'audience-new'],
          ].map(([label, n, id]) => (
            <Card key={id as string} style={{ flex: 1, gap: 2 }} testID={id as string}>
              <Text size="s" tone="muted">
                {label as string}
              </Text>
              <Text size="xl" weight="semibold">
                {fmt.number(n as number)}
              </Text>
            </Card>
          ))}
        </View>
      ) : null}
      {followers.isSuccess && list.length === 0 ? <Empty title={m.clubManage.followersEmpty} /> : list.map((p) => <PersonRow key={p.id} person={p} testID="audience-follower" />)}
      <LoadMore query={followers} />
    </Screen>
  );
}

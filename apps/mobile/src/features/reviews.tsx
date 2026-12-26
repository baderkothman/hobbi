import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { Empty, LoadMore } from '@/components/kit';
import { Button, Card, Text } from '@/components/ui';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';

const stars = (n: number) => '★'.repeat(n) + '☆'.repeat(5 - n);

/**
 * The club's public reviews on native (E03, E06): summary and reviews with the club's reply. With
 * `limit`, a preview that links to the club's Reviews tab.
 */
export function ClubReviews({ clubId, limit, title }: { clubId: string; limit?: number; title?: string }) {
  const { m, f } = useI18n();
  const fmt = useFormat();
  const params = { path: { clubId } };
  const reviews = useInfiniteQuery({
    queryKey: apiKey('/v1/clubs/{clubId}/reviews', { ...params, query: { limit: limit ?? 20 } }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/clubs/{clubId}/reviews', { params: { ...params, query: { cursor: pageParam, limit: limit ?? 20 } } })),
    getNextPageParam: nextCursor,
  });
  const summary = reviews.data?.pages[0]?.summary;
  const list = flattenPages(reviews.data?.pages).filter((r) => r.status === 'active');
  return (
    <View style={{ gap: 12 }} testID="public-reviews">
      {title ? (
        <Text size="l" weight="semibold" accessibilityRole="header">
          {title}
        </Text>
      ) : null}
      {summary && summary.count > 0 ? (
        <Text weight="semibold" testID="public-reviews-summary">
          {f(m.publicReviews.summary, { avg: summary.average != null ? fmt.number(summary.average) : '–', n: fmt.number(summary.count) })}
        </Text>
      ) : null}
      {reviews.isPending ? (
        <ActivityIndicator accessibilityLabel={m.common.loading} />
      ) : list.length === 0 ? (
        <Empty title={m.publicReviews.empty} />
      ) : (
        list.map((r) => (
          <Card key={r.id} testID="public-review" style={{ gap: 4 }}>
            <Text accessibilityLabel={f(m.explore.stars, { n: String(r.rating) })}>{stars(r.rating)}</Text>
            <Text weight="medium">{r.author?.displayName ?? m.clubManage.deletedUser}</Text>
            <Text size="s" tone="muted">{`${r.activity.title} · ${fmt.date(r.sessionStartsAt, { dateStyle: 'medium' })}`}</Text>
            {r.body ? <Text>{r.body}</Text> : null}
            {r.reply ? (
              <View style={{ borderStartWidth: 2, paddingStart: 10 }} testID="public-review-reply">
                <Text size="s" weight="medium">
                  {f(m.explore.clubReply, { club: r.club.name })}
                </Text>
                <Text size="s">{r.reply.body}</Text>
              </View>
            ) : null}
          </Card>
        ))
      )}
      {limit ? (
        summary && summary.count > list.length ? (
          <Button variant="ghost" title={m.publicReviews.seeAll} onPress={() => router.push({ pathname: '/clubs/[clubId]', params: { clubId, tab: 'reviews' } })} testID="public-reviews-all" />
        ) : null
      ) : (
        <LoadMore query={reviews} />
      )}
    </View>
  );
}

import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery } from '@tanstack/react-query';
import { ActivityIndicator, View } from 'react-native';
import { Empty, LoadMore } from '@/components/kit';
import { Card, Notice, Screen, Text } from '@/components/ui';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';

/** E21 on native: reviews you wrote, newest first, with the club's reply. */
export default function MyReviews() {
  const { m, f, errorMessage } = useI18n();
  const fmt = useFormat();
  const reviews = useInfiniteQuery({
    queryKey: apiKey('/v1/me/reviews'),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/me/reviews', { params: { query: { cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
  });
  const list = flattenPages(reviews.data?.pages);
  return (
    <Screen>
      {reviews.isPending ? (
        <ActivityIndicator accessibilityLabel={m.common.loading} />
      ) : reviews.isError ? (
        <Notice tone="danger" text={errorMessage(reviews.error)} />
      ) : list.length === 0 ? (
        <Empty title={m.explore.reviewsEmpty} body={m.explore.reviewsEmptyBody} />
      ) : (
        list.map((r) => (
          <Card key={r.id} testID="my-review" style={{ gap: 6 }}>
            <Text accessibilityLabel={f(m.explore.stars, { n: String(r.rating) })}>{'★'.repeat(r.rating) + '☆'.repeat(5 - r.rating)}</Text>
            <Text weight="semibold">{r.activity.title}</Text>
            <Text size="s" tone="muted">{`${r.club.name} · ${fmt.date(r.sessionStartsAt)}`}</Text>
            {r.body ? <Text>{r.body}</Text> : null}
            {r.reply ? (
              <View style={{ borderStartWidth: 2, paddingStart: 10, gap: 2 }} testID="my-review-reply">
                <Text size="s" weight="medium">
                  {f(m.explore.clubReply, { club: r.club.name })}
                </Text>
                <Text size="s">{r.reply.body}</Text>
              </View>
            ) : null}
          </Card>
        ))
      )}
      <LoadMore query={reviews} />
    </Screen>
  );
}

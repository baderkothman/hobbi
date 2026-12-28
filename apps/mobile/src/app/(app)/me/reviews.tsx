import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Empty, LoadMore } from '@/components/kit';
import { Button, Card, Notice, Screen, Text } from '@/components/ui';
import { accountContent } from '@/features/explorer-account-ui';
import { useTheme } from '@/lib/theme';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';

/** E21 on native: reviews you wrote, newest first, with the club's reply. */
export default function MyReviews() {
  const { m, f, errorMessage } = useI18n();
  const fmt = useFormat();
  const { colors } = useTheme();
  const reviews = useInfiniteQuery({
    queryKey: apiKey('/v1/me/reviews'),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/me/reviews', { params: { query: { cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
  });
  const list = flattenPages(reviews.data?.pages);
  return (
    <Screen contentStyle={accountContent}>
      {reviews.isPending ? (
        <ActivityIndicator accessibilityLabel={m.common.loading} />
      ) : reviews.isError ? (
        <Notice tone="danger" text={errorMessage(reviews.error)} />
      ) : list.length === 0 ? (
        <Empty title={m.explore.reviewsEmpty} body={m.explore.reviewsEmptyBody} />
      ) : (
        list.map((r) => (
          <Card key={r.id} testID="my-review" style={styles.review}>
            <View style={styles.heading}>
              <View style={styles.activity}>
                <Text size="l" weight="semibold" accessibilityRole="header">{r.activity.title}</Text>
                <Text size="s" tone="muted">{r.club.name}</Text>
              </View>
              <Text size="s" tone="muted">{fmt.date(r.createdAt, { dateStyle: 'medium' })}</Text>
            </View>
            <Text tone="accent" accessibilityLabel={f(m.explore.stars, { n: fmt.number(r.rating) })}>{'★'.repeat(r.rating) + '☆'.repeat(5 - r.rating)}</Text>
            {r.body ? <Text>{r.body}</Text> : null}
            {r.reply ? (
              <View style={[styles.reply, { borderStartColor: colors.primary, backgroundColor: colors.bg }]} testID="my-review-reply">
                <Text size="s" weight="medium">
                  {f(m.explore.clubReply, { club: r.club.name })}
                </Text>
                <Text size="xs" tone="muted">{fmt.date(r.reply.createdAt, { dateStyle: 'medium' })}</Text>
                <Text size="s">{r.reply.body}</Text>
              </View>
            ) : null}
            <Link href={{ pathname: '/activity/[activityId]', params: { activityId: r.activity.id } }} asChild>
              <Button variant="ghost" title={m.explore.viewActivity} style={styles.activityLink} />
            </Link>
          </Card>
        ))
      )}
      <LoadMore query={reviews} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  review: { borderRadius: 12, gap: 10, shadowOpacity: 0, elevation: 0 },
  heading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: 8 },
  activity: { flexGrow: 1, flexBasis: 180, gap: 2 },
  reply: { borderStartWidth: 2, padding: 10, gap: 3 },
  activityLink: { alignSelf: 'flex-start', paddingHorizontal: 0, minHeight: 44 },
});

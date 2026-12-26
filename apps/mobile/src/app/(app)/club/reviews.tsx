import { apiKey, flattenPages, nextCursor, unwrap, type components } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, Alert, View } from 'react-native';
import { Empty, LoadMore } from '@/components/kit';
import { Button, Card, Notice, Screen, Text, TextField } from '@/components/ui';
import { useMyClub } from '@/features/club';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';

type Review = components['schemas']['ReviewView'];

/** C21 on native: reviews with the rating summary, and the club's one public reply (BR-REV-2). */
export default function ClubReviews() {
  const { m, f, errorMessage } = useI18n();
  const fmt = useFormat();
  const clubId = useMyClub().club?.id ?? '';
  const params = { path: { clubId } };
  const reviews = useInfiniteQuery({
    queryKey: apiKey('/v1/clubs/{clubId}/reviews', params),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/clubs/{clubId}/reviews', { params: { ...params, query: { cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
    enabled: !!clubId,
  });
  const summary = reviews.data?.pages[0]?.summary;
  const list = flattenPages(reviews.data?.pages);
  return (
    <Screen>
      {summary && summary.count > 0 ? (
        <Text weight="semibold" testID="club-reviews-summary">
          {f(m.clubManage.reviewSummary, { avg: summary.average != null ? fmt.number(summary.average) : '–', n: fmt.number(summary.count) })}
        </Text>
      ) : null}
      {reviews.isPending ? (
        <ActivityIndicator accessibilityLabel={m.common.loading} />
      ) : reviews.isError ? (
        <Notice tone="danger" text={errorMessage(reviews.error)} />
      ) : list.length === 0 ? (
        <Empty title={m.clubManage.reviewsEmpty} />
      ) : (
        list.map((r) => <ReviewItem key={r.id} review={r} />)
      )}
      <LoadMore query={reviews} />
    </Screen>
  );
}

function ReviewItem({ review: r }: { review: Review }) {
  const { m, errorMessage } = useI18n();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(r.reply?.body ?? '');
  const reply = useMutation({
    mutationFn: () => unwrap(api.PUT('/v1/reviews/{reviewId}/reply', { params: { path: { reviewId: r.id } }, body: { body: body.trim() } })),
    onSuccess: async () => {
      setEditing(false);
      await queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/reviews') });
    },
    onError: (e) => Alert.alert(errorMessage(e)),
  });
  return (
    <Card testID="club-review" style={{ gap: 6 }}>
      <Text>{'★'.repeat(r.rating) + '☆'.repeat(5 - r.rating)}</Text>
      <Text weight="semibold">{`${r.author?.displayName ?? m.clubManage.deletedUser} · ${r.activity.title}`}</Text>
      {r.body ? <Text>{r.body}</Text> : null}
      {r.reply && !editing ? (
        <View style={{ borderStartWidth: 2, paddingStart: 10 }} testID="club-review-reply">
          <Text size="s" weight="medium">
            {m.clubManage.yourReply}
          </Text>
          <Text size="s">{r.reply.body}</Text>
        </View>
      ) : null}
      {r.status === 'active' ? (
        editing ? (
          <>
            <TextField label={m.clubManage.yourReply} value={body} onChangeText={setBody} maxLength={2000} multiline submitBehavior="blurAndSubmit" returnKeyType="done" testID="club-review-reply-body" />
            <Button title={m.clubManage.sendReply} loading={reply.isPending} disabled={!body.trim()} onPress={() => reply.mutate()} testID="club-review-reply-send" />
          </>
        ) : (
          <Button variant="secondary" title={r.reply ? m.clubManage.editReply : m.clubManage.reply} onPress={() => setEditing(true)} testID="club-review-reply-open" />
        )
      ) : null}
    </Card>
  );
}

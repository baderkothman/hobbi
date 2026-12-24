import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { Empty, LoadMore } from '@/components/kit';
import { Button, Notice, Screen } from '@/components/ui';
import { Composer, PostCard } from '@/features/community';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';

/** E11 on native: the feed (no stories rail yet, E14) and the composer. */
export default function Community() {
  const { m, errorMessage } = useI18n();
  const [composing, setComposing] = useState(false);
  const feed = useInfiniteQuery({
    queryKey: apiKey('/v1/feed'),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/feed', { params: { query: { cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
  });
  const posts = flattenPages(feed.data?.pages);
  return (
    <Screen edges={[]}>
      <Button title={m.community.compose} onPress={() => setComposing(true)} testID="compose-open" />
      {feed.isPending ? (
        <ActivityIndicator accessibilityLabel={m.common.loading} />
      ) : feed.isError ? (
        <Notice tone="danger" text={errorMessage(feed.error)} />
      ) : posts.length === 0 ? (
        <Empty title={m.community.feedEmpty} body={m.community.feedEmptyBody} />
      ) : (
        posts.map((p) => <PostCard key={p.id} post={p} />)
      )}
      <LoadMore query={feed} />
      <Composer visible={composing} onClose={() => setComposing(false)} />
    </Screen>
  );
}

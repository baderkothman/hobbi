import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Empty, LoadMore } from '@/components/kit';
import { Button, Notice, Screen } from '@/components/ui';
import { Composer, PostCard } from '@/features/community';
import { StoriesRail } from '@/features/stories';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';

/** E11 on native: the stories rail (E14), people search (E15), the feed and the composer. */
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
      <StoriesRail />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button title={m.community.compose} onPress={() => setComposing(true)} testID="compose-open" style={{ flex: 1 }} />
        <Button variant="secondary" title={m.explore.findPeople} onPress={() => router.push('/people')} testID="find-people" style={{ flex: 1 }} />
      </View>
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

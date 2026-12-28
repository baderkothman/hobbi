import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Empty, LoadMore } from '@/components/kit';
import { Notice, Screen } from '@/components/ui';
import { Composer, PostCard } from '@/features/community';
import { NotificationsButton } from '@/components/notifications-button';
import { SocialAction } from '@/features/social';
import { StoriesRail } from '@/features/stories';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';
import { useTheme } from '@/lib/theme';

/** E11 on native: the stories rail (E14), people search (E15), the feed and the composer. */
export default function Community() {
  const { m, errorMessage } = useI18n();
  const { colors } = useTheme();
  const [composing, setComposing] = useState(false);
  const feed = useInfiniteQuery({
    queryKey: apiKey('/v1/feed'),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/feed', { params: { query: { cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
  });
  const posts = flattenPages(feed.data?.pages);
  return (
    <Screen edges={[]} contentStyle={{ paddingHorizontal: 20 }}>
      <Stack.Screen options={{
        headerLargeTitle: false,
        headerTransparent: false,
        headerStyle: { backgroundColor: colors.bg },
        headerRight: () => (
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <SocialAction icon="compose" label={m.community.compose} onPress={() => setComposing(true)} testID="compose-open" />
            <SocialAction icon="search" label={m.explore.findPeople} onPress={() => router.push('/people')} testID="find-people" />
            <NotificationsButton />
          </View>
        ),
      }} />
      <StoriesRail />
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

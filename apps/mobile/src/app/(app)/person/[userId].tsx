import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { Empty, LoadMore, QueryState } from '@/components/kit';
import { Button, Screen, Text } from '@/components/ui';
import { PostCard } from '@/features/community';
import { useOpenConversation } from '@/features/messaging';
import { ReportButton } from '@/features/safety';
import { Avatar } from '@/features/social';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api, useMe } from '@/lib/session';
import { useTheme } from '@/lib/theme';

/**
 * E16 on native: name, bio, counts, follow, message, block and report. A blocked person answers 404
 * (BR-SAF-1), so after blocking the screen is replaced by E26 instead of refetching.
 */
export default function Person() {
  const { userId } = useLocalSearchParams<{ userId: string }>();
  const { m, f, errorMessage, rtl } = useI18n();
  const fmt = useFormat();
  const { colors } = useTheme();
  const me = useMe();
  const queryClient = useQueryClient();
  const params = { path: { userId } };
  const person = useQuery({ queryKey: apiKey('/v1/users/{userId}', params), queryFn: () => unwrap(api.GET('/v1/users/{userId}', { params })) });
  const refresh = () => queryClient.invalidateQueries({ queryKey: apiKey('/v1/users/{userId}', params) });
  const follow = useMutation({ mutationFn: () => unwrap(api.PUT('/v1/users/{userId}/follow', { params })), onSuccess: refresh, onError: (e) => Alert.alert(errorMessage(e)) });
  const unfollow = useMutation({ mutationFn: () => unwrap(api.DELETE('/v1/users/{userId}/follow', { params })), onSuccess: refresh, onError: (e) => Alert.alert(errorMessage(e)) });
  const block = useMutation({
    mutationFn: () => unwrap(api.PUT('/v1/users/{userId}/block', { params })),
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: apiKey('/v1/users/{userId}', params) });
      await queryClient.invalidateQueries({ queryKey: apiKey('/v1/me/blocks') });
      router.replace('/blocked');
    },
    onError: (e) => Alert.alert(errorMessage(e)),
  });
  const open = useOpenConversation();
  const mutual = useQuery({
    queryKey: apiKey('/v1/users/{userId}/mutual-connections', params),
    queryFn: () => unwrap(api.GET('/v1/users/{userId}/mutual-connections', { params: { ...params, query: { limit: 3 } } })),
    enabled: me.data?.accountType === 'explorer' && !!person.data && !person.data.viewer.self,
  });
  const posts = useInfiniteQuery({
    queryKey: apiKey('/v1/users/{userId}/posts', params),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/users/{userId}/posts', { params: { ...params, query: { cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
    enabled: person.isSuccess,
  });
  const postList = flattenPages(posts.data?.pages);
  return (
    <Screen contentStyle={{ paddingHorizontal: 20 }}>
      <QueryState query={person}>
        {(p) => (
          <>
            <Stack.Screen options={{ title: p.displayName }} />
            <View style={[styles.summary, { backgroundColor: colors.surface, borderColor: colors.line }]}>
              <Avatar name={p.displayName} url={p.avatar?.url} size={76} />
              <View style={{ gap: 4 }}>
                <Text size="2xl" weight="bold" accessibilityRole="header">{p.displayName}</Text>
                {p.username ? <Text size="s" tone="muted">{`@${p.username}`}</Text> : null}
              </View>
              {p.bio ? <Text>{p.bio}</Text> : null}
              <Pressable
                accessibilityRole="link"
                style={styles.stats}
                onPress={() => router.push({ pathname: '/connections/[userId]', params: { userId } })}
                testID="person-connections"
              >
                <Text size="s" weight="semibold" tone="accent">{f(m.person.followers, { n: fmt.number(p.followerCount) })}</Text>
                <Text size="s" weight="semibold" tone="accent">{f(m.person.following, { n: fmt.number(p.followingCount) })}</Text>
                {p.viewer.followsYou ? <Text size="xs" tone="muted">{m.person.followsYou}</Text> : null}
              </Pressable>
              {mutual.data?.data.length ? (
                <Text size="s" tone="muted">
                  {f(m.person.mutual, { names: mutual.data.data.map((peer) => peer.displayName).join(rtl ? '، ' : ', ') })}
                </Text>
              ) : null}
            </View>
            {me.data?.accountType === 'explorer' && !p.viewer.self ? (
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {p.viewer.following ? (
                  <Button variant="secondary" title={`✓ ${m.person.unfollow}`} onPress={() => unfollow.mutate()} style={{ flex: 1 }} testID="person-unfollow" />
                ) : (
                  <Button title={m.person.follow} onPress={() => follow.mutate()} style={{ flex: 1 }} testID="person-follow" />
                )}
                <Button variant="secondary" title={m.person.message} loading={open.isPending} onPress={() => open.mutate({ userId })} style={{ flex: 1 }} testID="person-message" />
              </View>
            ) : null}
            {me.data && !p.viewer.self ? (
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <ReportButton targetType="user" targetId={userId} testID="person-report" />
                </View>
                {me.data.accountType === 'explorer' ? (
                  <Button
                    variant="ghost"
                    title={m.safety.block}
                    style={{ flex: 1 }}
                    testID="person-block"
                    onPress={() =>
                      Alert.alert(f(m.safety.blockTitle, { name: p.displayName }), m.safety.blockBody, [
                        { text: m.common.cancel, style: 'cancel' },
                        { text: m.safety.block, style: 'destructive', onPress: () => block.mutate() },
                      ])
                    }
                  />
                ) : null}
              </View>
            ) : null}
          </>
        )}
      </QueryState>
      {person.isSuccess ? (
        <>
          <Text size="l" weight="semibold" accessibilityRole="header">
            {m.publicReviews.posts}
          </Text>
          {posts.isSuccess && postList.length === 0 ? <Empty title={m.publicReviews.noPosts} /> : postList.map((p) => <PostCard key={p.id} post={p} />)}
          <LoadMore query={posts} />
        </>
      ) : null}
    </Screen>
  );
}


const styles = StyleSheet.create({
  summary: { gap: 12, padding: 16, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth },
  stats: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, minHeight: 44 },
});

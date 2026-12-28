import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { categoryName } from '@hobbi/i18n';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { LoadMore, QueryState } from '@/components/kit';
import { Button, Screen, Text } from '@/components/ui';
import { AccountGroup, accountContent } from '@/features/explorer-account-ui';
import { PostCard } from '@/features/community';
import { Avatar } from '@/features/social';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api, useMe } from '@/lib/session';
import { useTheme } from '@/lib/theme';

/**
 * E22 on native, the explorer's last tab: name, username, city, bio, counts, interests and posts,
 * with edit profile (E23), connections (E17), reviews (E21), interests (A06) and Settings (E24).
 * A pending avatar is visible to its owner only (BR-MED-3).
 */
export default function Profile() {
  const { m, f, locale } = useI18n();
  const fmt = useFormat();
  const { colors } = useTheme();
  const me = useMe();
  const id = me.data?.id ?? '';
  const params = { path: { userId: id } };
  const profile = useQuery({ queryKey: apiKey('/v1/users/{userId}', params), queryFn: () => unwrap(api.GET('/v1/users/{userId}', { params })), enabled: !!id });
  const posts = useInfiniteQuery({
    queryKey: apiKey('/v1/users/{userId}/posts', params),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/users/{userId}/posts', { params: { ...params, query: { cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
    enabled: !!id,
  });
  const postRows = flattenPages(posts.data?.pages);
  return (
    <Screen contentStyle={accountContent}>
      <Stack.Screen options={{
        headerRight: () => (
          <Pressable accessibilityRole="button" onPress={() => router.push('/profile/settings')} testID="me-settings" style={styles.headerAction}>
            <Text tone="accent" weight="semibold" size="s">{m.explore.settings}</Text>
          </Pressable>
        ),
      }} />
      <QueryState query={me}>
        {(u) => (
          <>
            <View style={styles.identity}>
              <Avatar name={u.displayName} url={u.avatar?.url} size={80} />
              <View style={styles.name}>
                <Text size="2xl" weight="bold" accessibilityRole="header" testID="me-name">{u.displayName}</Text>
                {u.username ? <Text tone="muted">{`@${u.username}`}</Text> : null}
                <Text size="s" tone="muted">
                  {[u.city, f(m.explore.joined, { time: fmt.date(u.createdAt, { month: 'long', year: 'numeric' }) })].filter(Boolean).join(' · ')}
                </Text>
              </View>
            </View>
            {u.bio ? <Text testID="me-bio">{u.bio}</Text> : null}
            <Button variant="secondary" title={m.explore.editProfile} onPress={() => router.push('/me/edit')} testID="me-edit" />
            <AccountGroup>
              <Pressable
                accessibilityRole="link"
                onPress={() => router.push({ pathname: '/connections/[userId]', params: { userId: u.id } })}
                testID="me-connections"
                style={({ pressed }) => [styles.connections, { opacity: pressed ? 0.7 : 1 }]}
              >
                {profile.data ? (
                  <View style={styles.counts} testID="me-counts">
                    <Text weight="semibold">{f(m.person.followers, { n: fmt.number(profile.data.followerCount) })}</Text>
                    <Text weight="semibold">{f(m.person.following, { n: fmt.number(profile.data.followingCount) })}</Text>
                  </View>
                ) : <Text weight="semibold" style={{ flex: 1 }}>{m.explore.connections}</Text>}
                <Text aria-hidden tone="muted">{locale === 'ar' ? '‹' : '›'}</Text>
              </Pressable>
            </AccountGroup>
            <View style={styles.section} testID="me-interests">
              <View style={styles.sectionHeading}>
                <Text size="l" weight="semibold" accessibilityRole="header" style={{ flex: 1 }}>{m.explore.interests}</Text>
                <Button variant="ghost" title={m.explore.editInterests} onPress={() => router.push('/interests')} testID="me-edit-interests" style={styles.inlineButton} />
              </View>
              {u.interests.length ? (
                <View style={styles.chips}>
                  {u.interests.map((c) => (
                    <View key={c.id} style={[styles.chip, { backgroundColor: colors.tealSoft }]}>
                      <Text size="s" tone="accent">{categoryName(locale, c.slug, c.name)}</Text>
                    </View>
                  ))}
                </View>
              ) : <Text tone="muted">{m.explore.noInterests}</Text>}
            </View>
            <View style={[styles.sectionHeading, styles.postsHeading, { borderTopColor: colors.line }]}>
              <Text size="l" weight="semibold" accessibilityRole="header" style={{ flex: 1 }}>{m.explore.profilePosts}</Text>
              <Button variant="ghost" title={m.explore.myReviews} onPress={() => router.push('/me/reviews')} testID="me-reviews" style={styles.inlineButton} />
            </View>
          </>
        )}
      </QueryState>
      {posts.isSuccess && !postRows.length ? <Text tone="muted">{m.explore.profilePostsEmpty}</Text> : null}
      {postRows.map((p) => <PostCard key={p.id} post={p} />)}
      <LoadMore query={posts} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  headerAction: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  name: { flex: 1, gap: 2 },
  connections: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  counts: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 4 },
  section: { gap: 6 },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  postsHeading: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 4 },
  inlineButton: { minHeight: 44, paddingHorizontal: 0, flexShrink: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6 },
});

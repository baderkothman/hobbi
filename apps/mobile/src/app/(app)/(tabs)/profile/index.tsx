import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { categoryName } from '@hobbi/i18n';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { View } from 'react-native';
import { LoadMore, QueryState } from '@/components/kit';
import { Card, Screen, Text } from '@/components/ui';
import { PostCard } from '@/features/community';
import { Avatar, LinkRow } from '@/features/social';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api, useMe } from '@/lib/session';

/**
 * E22 on native, the explorer's last tab: name, username, city, bio, counts, interests and posts,
 * with edit profile (E23), connections (E17), reviews (E21), interests (A06) and Settings (E24).
 * A pending avatar is visible to its owner only (BR-MED-3).
 */
export default function Profile() {
  const { m, f, locale } = useI18n();
  const fmt = useFormat();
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
  return (
    <Screen>
      <QueryState query={me}>
        {(u) => (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
              <Avatar name={u.displayName} url={u.avatar?.url} size={72} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text size="xl" weight="semibold" accessibilityRole="header" testID="me-name">
                  {u.displayName}
                </Text>
                {u.username ? <Text tone="muted">{`@${u.username}`}</Text> : null}
                <Text size="s" tone="muted">
                  {[u.city, f(m.explore.joined, { time: fmt.date(u.createdAt, { month: 'long', year: 'numeric' }) })].filter(Boolean).join(' · ')}
                </Text>
              </View>
            </View>
            {u.bio ? <Text testID="me-bio">{u.bio}</Text> : null}
            {profile.data ? (
              <Text size="s" tone="muted" testID="me-counts">
                {`${f(m.person.followers, { n: fmt.number(profile.data.followerCount) })} · ${f(m.person.following, { n: fmt.number(profile.data.followingCount) })}`}
              </Text>
            ) : null}
            <Card testID="me-interests">
              <Text weight="semibold">{m.explore.interests}</Text>
              <Text tone={u.interests.length ? 'ink' : 'muted'}>{u.interests.length ? u.interests.map((c) => categoryName(locale, c.slug, c.name)).join(' · ') : m.explore.noInterests}</Text>
            </Card>
            <View>
              <LinkRow label={m.explore.editProfile} href="/me/edit" testID="me-edit" />
              <LinkRow label={m.explore.connections} href={{ pathname: '/connections/[userId]', params: { userId: u.id } }} testID="me-connections" />
              <LinkRow label={m.explore.myReviews} href="/me/reviews" testID="me-reviews" />
              <LinkRow label={m.explore.editInterests} href="/interests" testID="me-edit-interests" />
              <LinkRow label={m.explore.settings} href="/profile/settings" testID="me-settings" />
            </View>
          </>
        )}
      </QueryState>
      {flattenPages(posts.data?.pages).map((p) => (
        <PostCard key={p.id} post={p} />
      ))}
      <LoadMore query={posts} />
    </Screen>
  );
}

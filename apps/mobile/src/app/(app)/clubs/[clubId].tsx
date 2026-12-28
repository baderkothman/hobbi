import { ApiError, apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, View } from 'react-native';
import { ActivityCard, Empty, LoadMore, VerifiedMark } from '@/components/kit';
import { Button, Card, Notice, Screen, Segmented, Text } from '@/components/ui';
import { useLocations } from '@/features/club';
import { Composer, PostCard } from '@/features/community';
import { useOpenConversation } from '@/features/messaging';
import { useI18n } from '@/lib/i18n';
import { ClubReviews } from '@/features/reviews';
import { ReportButton } from '@/features/safety';
import { api, useMe } from '@/lib/session';

type Tab = 'about' | 'activities' | 'posts' | 'reviews';

/**
 * E06 on native: explorers follow, mute, join or request to join (by `membershipMode`), withdraw,
 * leave and message. Club and admin accounts get no follow or join controls.
 */
export default function ClubProfile() {
  const { clubId, tab: initialTab } = useLocalSearchParams<{ clubId: string; tab?: string }>();
  const { m, errorMessage } = useI18n();
  const me = useMe();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>(initialTab === 'reviews' ? 'reviews' : 'about');
  const [composing, setComposing] = useState(false);
  const params = { path: { clubId } };
  const locations = useLocations(tab === 'about' && me.data?.accountType === 'explorer' ? clubId : undefined);
  const club = useQuery({ queryKey: apiKey('/v1/clubs/{clubId}', params), queryFn: () => unwrap(api.GET('/v1/clubs/{clubId}', { params })) });
  const refresh = () => Promise.all([queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}', params) }), queryClient.invalidateQueries({ queryKey: apiKey('/v1/feed') })]);
  const onError = (e: unknown) => Alert.alert(errorMessage(e));
  const follow = useMutation({ mutationFn: () => unwrap(api.PUT('/v1/clubs/{clubId}/follow', { params })), onSuccess: refresh, onError });
  const unfollow = useMutation({ mutationFn: () => unwrap(api.DELETE('/v1/clubs/{clubId}/follow', { params })), onSuccess: refresh, onError });
  const mute = useMutation({ mutationFn: (muted: boolean) => unwrap(api.PATCH('/v1/clubs/{clubId}/follow', { params, body: { muted } })), onSuccess: refresh, onError });
  const join = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/clubs/{clubId}/membership-requests', { params })),
    onSuccess: async (r) => {
      Alert.alert(r.status === 'active' ? m.clubProfile.joined : m.clubProfile.requested);
      await refresh();
    },
    onError,
  });
  const withdraw = useMutation({ mutationFn: (requestId: string) => unwrap(api.DELETE('/v1/membership-requests/{requestId}', { params: { path: { requestId } } })), onSuccess: refresh, onError });
  const leave = useMutation({
    mutationFn: () => unwrap(api.DELETE('/v1/clubs/{clubId}/members/{userId}', { params: { path: { clubId, userId: me.data!.id } } })),
    onSuccess: refresh,
    onError,
  });
  const open = useOpenConversation();
  const activities = useInfiniteQuery({
    queryKey: apiKey('/v1/activities', { query: { clubId } }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/activities', { params: { query: { clubId, cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
    enabled: tab === 'activities',
  });
  const posts = useInfiniteQuery({
    queryKey: apiKey('/v1/clubs/{clubId}/posts', params),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/clubs/{clubId}/posts', { params: { ...params, query: { cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
    enabled: tab === 'posts',
  });

  if (club.isPending) return <ActivityIndicator style={{ marginTop: 120 }} accessibilityLabel={m.common.loading} />;
  if (club.isError)
    return (
      <Screen>
        {club.error instanceof ApiError && club.error.failure.kind === 'not_found' ? <Empty title={m.activity.unavailable} /> : <Notice tone="danger" text={errorMessage(club.error)} />}
      </Screen>
    );
  const c = club.data;
  const explorer = c.explorer ?? null;
  const membership = explorer?.membership ?? null;
  const memberActive = membership?.status === 'active';
  const isExplorer = me.data?.accountType === 'explorer';

  return (
    <Screen>
      <Stack.Screen options={{ title: c.name }} />
      {isExplorer && c.cover?.status === 'approved' && c.cover.url ? (
        <Image source={{ uri: c.cover.url, cacheKey: c.cover.mediaId }} style={{ width: '100%', height: 182, borderRadius: 12 }} contentFit="cover" accessibilityIgnoresInvertColors />
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        {isExplorer && c.logo?.status === 'approved' && c.logo.url ? (
          <Image source={{ uri: c.logo.url, cacheKey: c.logo.mediaId }} style={{ width: 56, height: 56, borderRadius: 28 }} contentFit="cover" accessibilityIgnoresInvertColors />
        ) : null}
        <View style={{ flex: 1, gap: 4 }}>
          <Text size="2xl" weight="bold" accessibilityRole="header" testID="club-name">{c.name}</Text>
          {c.verified ? <VerifiedMark /> : null}
        </View>
      </View>
      {!isExplorer ? (
        <Text size="s" tone="muted" testID="clubs-cant-follow">
          {m.clubProfile.clubsCantFollow}
        </Text>
      ) : (
        <View style={{ gap: 8 }} testID="club-actions">
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {explorer?.following ? (
              <Button variant="secondary" title={`✓ ${m.clubProfile.following}`} onPress={() => unfollow.mutate()} style={{ flex: 1 }} testID="club-unfollow" />
            ) : (
              <Button title={m.clubProfile.follow} onPress={() => follow.mutate()} style={{ flex: 1 }} testID="club-follow" />
            )}
            <Button variant="secondary" title={m.clubProfile.message} loading={open.isPending} onPress={() => open.mutate({ clubId })} style={{ flex: 1 }} testID="club-message" />
          </View>
          {explorer?.following ? (
            <Button
              variant="ghost"
              title={explorer.muted ? m.clubProfile.unmute : m.clubProfile.mute}
              accessibilityState={{ selected: explorer.muted }}
              onPress={() => mute.mutate(!explorer.muted)}
              testID="club-mute"
            />
          ) : null}
          {memberActive ? (
            <Button
              variant="ghost"
              title={`${m.clubProfile.member} · ${m.clubProfile.leave}`}
              testID="club-leave"
              onPress={() =>
                Alert.alert(m.clubProfile.leaveTitle, m.clubProfile.leaveBody, [
                  { text: m.common.cancel, style: 'cancel' },
                  { text: m.clubProfile.leave, style: 'destructive', onPress: () => leave.mutate() },
                ])
              }
            />
          ) : membership?.status === 'pending' ? (
            <Button variant="secondary" title={`${m.clubProfile.pending} · ${m.clubProfile.withdraw}`} onPress={() => withdraw.mutate(membership.id)} testID="club-withdraw" />
          ) : (
            <Button variant="secondary" title={c.membershipMode === 'approval' ? m.clubProfile.requestJoin : m.clubProfile.join} onPress={() => join.mutate()} testID="club-join" />
          )}
          {explorer?.muted ? (
            <Text size="s" tone="muted">
              {m.clubProfile.muted}
            </Text>
          ) : null}
          <ReportButton targetType="club" targetId={clubId} testID="club-report" />
        </View>
      )}
      <Segmented label={c.name} value={tab} onChange={setTab} options={(['about', 'activities', 'posts', 'reviews'] as const).map((t) => ({ value: t, label: m.clubProfile.tabs[t] }))} />
      {tab === 'about' ? (
        <View style={{ gap: 12 }}>
          {c.description ? <Text>{c.description}</Text> : null}
          {c.contactEmail ? <Text tone="accent">{c.contactEmail}</Text> : null}
          {c.website ? <Text tone="accent">{c.website}</Text> : null}
          {locations.data?.data.map((location) => (
            <Card key={location.id} style={{ gap: 4 }}>
              <Text weight="semibold">{location.name}</Text>
              <Text size="s" tone="muted">{[location.addressLine1, location.addressLine2, location.city].filter(Boolean).join(', ')}</Text>
            </Card>
          ))}
        </View>
      ) : tab === 'activities' ? (
        activities.isPending ? (
          <ActivityIndicator />
        ) : flattenPages(activities.data?.pages).length === 0 ? (
          <Empty title={m.clubProfile.noActivities} />
        ) : (
          flattenPages(activities.data?.pages).map((a) => <ActivityCard key={a.id} activity={a} />)
        )
      ) : tab === 'reviews' ? (
        <ClubReviews clubId={c.id} />
      ) : (
        <View style={{ gap: 10 }}>
          {isExplorer && memberActive ? <Button title={m.clubProfile.postHere} onPress={() => setComposing(true)} testID="compose-open" /> : null}
          {posts.isPending ? (
            <ActivityIndicator />
          ) : flattenPages(posts.data?.pages).length === 0 ? (
            <Empty title={m.clubProfile.noPosts} />
          ) : (
            flattenPages(posts.data?.pages).map((p) => <PostCard key={p.id} post={p} />)
          )}
          <LoadMore query={posts} />
        </View>
      )}
      <Composer community={{ id: c.id, name: c.name }} visible={composing} onClose={() => setComposing(false)} />
    </Screen>
  );
}

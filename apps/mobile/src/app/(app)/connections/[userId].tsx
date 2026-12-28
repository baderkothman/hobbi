import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Chip, Empty, LoadMore, VerifiedMark } from '@/components/kit';
import { Notice, Screen, Text } from '@/components/ui';
import { Avatar, PersonRow } from '@/features/social';
import { useI18n } from '@/lib/i18n';
import { api, useMe } from '@/lib/session';
import { useTheme } from '@/lib/theme';

type Tab = 'followers' | 'following' | 'friends';

/** E17 on native: followers and following (people or clubs) of a person; friends on your own profile only. */
export default function Connections() {
  const { userId, tab: initial } = useLocalSearchParams<{ userId: string; tab?: Tab }>();
  const { m, errorMessage } = useI18n();
  const { colors } = useTheme();
  const me = useMe();
  const own = me.data?.id === userId;
  const tabs: Tab[] = own ? ['followers', 'following', 'friends'] : ['followers', 'following'];
  const [selected, setTab] = useState<Tab>(initial ?? 'followers');
  const tab = tabs.includes(selected) ? selected : 'followers';
  const [type, setType] = useState<'person' | 'club'>('person');
  const params = { path: { userId } };
  const followers = useInfiniteQuery({
    queryKey: apiKey('/v1/users/{userId}/followers', params),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/users/{userId}/followers', { params: { ...params, query: { cursor: pageParam, limit: 30 } } })),
    getNextPageParam: nextCursor,
    enabled: tab === 'followers',
  });
  const following = useInfiniteQuery({
    queryKey: apiKey('/v1/users/{userId}/following', { ...params, query: { type } }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/users/{userId}/following', { params: { ...params, query: { type, cursor: pageParam, limit: 30 } } })),
    getNextPageParam: nextCursor,
    enabled: tab === 'following',
  });
  const friends = useInfiniteQuery({
    queryKey: apiKey('/v1/me/friends'),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/me/friends', { params: { query: { cursor: pageParam, limit: 30 } } })),
    getNextPageParam: nextCursor,
    enabled: tab === 'friends' && own,
  });
  const active = tab === 'followers' ? followers : tab === 'following' ? following : friends;
  const labels: Record<Tab, string> = { followers: m.explore.followers, following: m.explore.following, friends: m.explore.friends };
  const people = tab === 'following' ? [] : flattenPages((tab === 'followers' ? followers : friends).data?.pages);
  const followed = tab === 'following' ? flattenPages(following.data?.pages) : [];
  const empty = tab === 'following' ? followed.length === 0 : people.length === 0;
  return (
    <Screen contentStyle={{ paddingHorizontal: 20 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {tabs.map((t) => (
          <Chip key={t} label={labels[t]} active={tab === t} onPress={() => setTab(t)} testID={`connections-${t}`} />
        ))}
      </View>
      {tab === 'following' ? (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Chip label={m.explore.people} active={type === 'person'} onPress={() => setType('person')} testID="following-person" />
          <Chip label={m.explore.clubs} active={type === 'club'} onPress={() => setType('club')} testID="following-club" />
        </View>
      ) : null}
      {tab === 'friends' ? (
        <Text size="s" tone="muted">
          {m.explore.friendsLead}
        </Text>
      ) : null}
      {active.isPending ? (
        <ActivityIndicator accessibilityLabel={m.common.loading} />
      ) : active.isError ? (
        <Notice tone="danger" text={errorMessage(active.error)} />
      ) : empty ? (
        <Empty title={m.explore.connectionsEmpty} />
      ) : tab === 'following' ? (
        followed.map((item) =>
          item.person ? (
            <PersonRow key={`p-${item.person.id}`} person={item.person} testID="connection" />
          ) : item.club ? (
            <Pressable
              key={`c-${item.club.id}`}
              accessibilityRole="link"
              onPress={() => router.push({ pathname: '/clubs/[clubId]', params: { clubId: item.club!.id } })}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 68, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line }}
              testID="connection"
            >
              <Avatar name={item.club.name} />
              <Text weight="semibold" style={{ flexShrink: 1 }}>{item.club.name}</Text>
              {item.club.verified ? <VerifiedMark /> : null}
            </Pressable>
          ) : null,
        )
      ) : (
        people.map((p) => <PersonRow key={p.id} person={p} testID="connection" />)
      )}
      <LoadMore query={active} />
    </Screen>
  );
}

import { apiKey, unwrap } from '@hobbi/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Alert, Pressable, View } from 'react-native';
import { QueryState } from '@/components/kit';
import { Button, Screen, Text } from '@/components/ui';
import { useOpenConversation } from '@/features/messaging';
import { ReportButton } from '@/features/safety';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api, useMe } from '@/lib/session';

/**
 * E16 on native: name, bio, counts, follow, message, block and report. A blocked person answers 404
 * (BR-SAF-1), so after blocking the screen is replaced by E26 instead of refetching.
 */
export default function Person() {
  const { userId } = useLocalSearchParams<{ userId: string }>();
  const { m, f, errorMessage } = useI18n();
  const fmt = useFormat();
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
  return (
    <Screen>
      <QueryState query={person}>
        {(p) => (
          <>
            <Stack.Screen options={{ title: p.displayName }} />
            <Text size="2xl" weight="semibold" accessibilityRole="header">
              {p.displayName}
            </Text>
            <Pressable accessibilityRole="link" onPress={() => router.push({ pathname: '/connections/[userId]', params: { userId } })} testID="person-connections">
              <Text size="s" tone="accent">
                {`${f(m.person.followers, { n: fmt.number(p.followerCount) })} · ${f(m.person.following, { n: fmt.number(p.followingCount) })}${p.viewer.followsYou ? ` · ${m.person.followsYou}` : ''}`}
              </Text>
            </Pressable>
            {p.bio ? <Text>{p.bio}</Text> : null}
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
    </Screen>
  );
}

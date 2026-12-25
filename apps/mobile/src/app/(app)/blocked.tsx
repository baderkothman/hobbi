import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ActivityIndicator, Alert, View } from 'react-native';
import { Empty, LoadMore } from '@/components/kit';
import { Button, Card, Notice, Screen, Text } from '@/components/ui';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';

/** E26 on native: the people this account blocked, with unblock. Unblocking does not restore follows (BR-SAF-1). */
export default function Blocked() {
  const { m, f, errorMessage } = useI18n();
  const fmt = useFormat();
  const queryClient = useQueryClient();
  const blocks = useInfiniteQuery({
    queryKey: apiKey('/v1/me/blocks'),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/me/blocks', { params: { query: { cursor: pageParam, limit: 50 } } })),
    getNextPageParam: nextCursor,
  });
  const unblock = useMutation({
    mutationFn: (person: { id: string; displayName: string }) => unwrap(api.DELETE('/v1/users/{userId}/block', { params: { path: { userId: person.id } } })),
    onSuccess: async (_, person) => {
      Alert.alert(f(m.safety.unblocked, { name: person.displayName }));
      await Promise.all([queryClient.invalidateQueries({ queryKey: apiKey('/v1/me/blocks') }), queryClient.invalidateQueries({ queryKey: apiKey('/v1/users/{userId}') })]);
    },
    onError: (e) => Alert.alert(errorMessage(e)),
  });
  const list = flattenPages(blocks.data?.pages);
  return (
    <Screen>
      <Text tone="muted">{m.safety.blockedLead}</Text>
      {blocks.isPending ? (
        <ActivityIndicator accessibilityLabel={m.common.loading} />
      ) : blocks.isError ? (
        <>
          <Notice tone="danger" text={errorMessage(blocks.error)} />
          <Button variant="secondary" title={m.common.retry} onPress={() => void blocks.refetch()} />
        </>
      ) : list.length === 0 ? (
        <Empty title={m.safety.blockedEmpty} body={m.safety.blockedEmptyBody} testID="blocked-empty" />
      ) : (
        list.map((b) => (
          <Card key={b.id} testID="blocked-person" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text weight="semibold">{b.displayName}</Text>
              <Text size="s" tone="muted">
                {f(m.safety.blockedSince, { time: fmt.date(b.blockedAt) })}
              </Text>
            </View>
            <Button variant="secondary" title={m.safety.unblock} disabled={unblock.isPending} onPress={() => unblock.mutate(b)} testID="unblock" />
          </Card>
        ))
      )}
      <LoadMore query={blocks} />
    </Screen>
  );
}

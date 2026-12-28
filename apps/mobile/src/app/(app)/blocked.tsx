import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ActivityIndicator, Alert, StyleSheet, View } from 'react-native';
import { Empty, LoadMore } from '@/components/kit';
import { Button, Notice, Screen, Text } from '@/components/ui';
import { AccountGroup, accountContent } from '@/features/explorer-account-ui';
import { Avatar } from '@/features/social';
import { useTheme } from '@/lib/theme';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';

/** E26 on native: the people this account blocked, with unblock. Unblocking does not restore follows (BR-SAF-1). */
export default function Blocked() {
  const { m, f, errorMessage } = useI18n();
  const fmt = useFormat();
  const { colors } = useTheme();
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
    <Screen contentStyle={accountContent}>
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
        <AccountGroup>
          {list.map((b, index) => (
            <View key={b.id} testID="blocked-person" style={[styles.row, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line }]}>
              <Avatar name={b.displayName} size={40} />
              <View style={styles.person}>
                <Text weight="semibold">{b.displayName}</Text>
                {b.username ? <Text size="s" tone="muted">{`@${b.username}`}</Text> : null}
                <Text size="s" tone="muted">{f(m.safety.blockedSince, { time: fmt.date(b.blockedAt, { dateStyle: 'medium' }) })}</Text>
              </View>
              <Button
                variant="secondary"
                title={m.safety.unblock}
                disabled={unblock.isPending}
                onPress={() => Alert.alert(f(m.safety.unblockTitle, { name: b.displayName }), m.safety.unblockBody, [
                  { text: m.common.cancel, style: 'cancel' },
                  { text: m.safety.confirmUnblock, onPress: () => unblock.mutate(b) },
                ])}
                testID="unblock"
                style={styles.unblock}
              />
            </View>
          ))}
        </AccountGroup>
      )}
      <LoadMore query={blocks} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 10, rowGap: 8, padding: 12 },
  person: { flex: 1, minWidth: 92, gap: 2 },
  unblock: { paddingHorizontal: 12 },
});

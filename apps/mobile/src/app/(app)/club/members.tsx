import { apiKey, flattenPages, nextCursor, unwrap, type components } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ActivityIndicator, Alert, View } from 'react-native';
import { Empty, LoadMore } from '@/components/kit';
import { Button, Card, Screen, Text } from '@/components/ui';
import { useMyClub } from '@/features/club';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';

type Membership = components['schemas']['MembershipView'];

/** C14 on native: requests to join (approval mode, BR-COM-6) and current members. */
export default function Members() {
  const { m, f, errorMessage } = useI18n();
  const fmt = useFormat();
  const queryClient = useQueryClient();
  const clubId = useMyClub().club?.id;
  const params = { path: { clubId: clubId ?? '' } };
  const requests = useInfiniteQuery({
    queryKey: apiKey('/v1/clubs/{clubId}/membership-requests', params),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/clubs/{clubId}/membership-requests', { params: { ...params, query: { cursor: pageParam, limit: 50 } } })),
    getNextPageParam: nextCursor,
    enabled: !!clubId,
  });
  const members = useInfiniteQuery({
    queryKey: apiKey('/v1/clubs/{clubId}/members', params),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/clubs/{clubId}/members', { params: { ...params, query: { cursor: pageParam, limit: 50 } } })),
    getNextPageParam: nextCursor,
    enabled: !!clubId,
  });
  const refresh = () =>
    Promise.all([queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/membership-requests') }), queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/members') })]);
  const onError = (e: unknown) => Alert.alert(errorMessage(e));
  const approve = useMutation({ mutationFn: (r: Membership) => unwrap(api.POST('/v1/membership-requests/{requestId}/approve', { params: { path: { requestId: r.id } } })), onSuccess: refresh, onError });
  const reject = useMutation({ mutationFn: (r: Membership) => unwrap(api.POST('/v1/membership-requests/{requestId}/reject', { params: { path: { requestId: r.id } } })), onSuccess: refresh, onError });
  const remove = useMutation({ mutationFn: (userId: string) => unwrap(api.DELETE('/v1/clubs/{clubId}/members/{userId}', { params: { path: { clubId: clubId!, userId } } })), onSuccess: refresh, onError });
  const pending = flattenPages(requests.data?.pages);
  const current = flattenPages(members.data?.pages);
  return (
    <Screen>
      <Text size="l" weight="semibold" accessibilityRole="header">
        {m.members.requests}
      </Text>
      {requests.isPending ? (
        <ActivityIndicator />
      ) : pending.length === 0 ? (
        <Empty title={m.members.noRequests} body={m.members.noRequestsBody} />
      ) : (
        pending.map((r) => (
          <Card key={r.id} testID="membership-request">
            <Text weight="semibold">{r.person?.displayName ?? ''}</Text>
            <Text size="xs" tone="muted">
              {fmt.date(r.createdAt)}
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button title={m.members.approve} onPress={() => approve.mutate(r)} style={{ flex: 1 }} testID="membership-approve" />
              <Button variant="secondary" title={m.members.reject} onPress={() => reject.mutate(r)} style={{ flex: 1 }} />
            </View>
          </Card>
        ))
      )}
      <LoadMore query={requests} />
      <Text size="l" weight="semibold" accessibilityRole="header">
        {m.members.current}
      </Text>
      {current.length === 0 && !members.isPending ? (
        <Text tone="muted">{m.members.noMembers}</Text>
      ) : (
        current.map((x) => (
          <Card key={x.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12 }} testID="member">
            <Text style={{ flex: 1 }} weight="medium">
              {x.person?.displayName ?? ''}
            </Text>
            <Button
              variant="ghost"
              title={m.members.remove}
              onPress={() =>
                x.person &&
                Alert.alert(f(m.members.removeTitle, { name: x.person.displayName }), m.members.removeBody, [
                  { text: m.common.cancel, style: 'cancel' },
                  { text: m.members.remove, style: 'destructive', onPress: () => remove.mutate(x.person!.id) },
                ])
              }
            />
          </Card>
        ))
      )}
      <LoadMore query={members} />
    </Screen>
  );
}

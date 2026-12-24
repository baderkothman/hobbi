import { apiKey, flattenPages, nextCursor, unwrap, type components } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, View } from 'react-native';
import { Empty, LoadMore } from '@/components/kit';
import { Button, Card, Notice, Screen, Segmented, StatusBadge, Text } from '@/components/ui';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';

type Entry = components['schemas']['WaitlistEntryView'];
type Filter = 'waiting' | 'offered' | 'all';

/**
 * C12 on native: the session's waitlist. Freed seats are offered automatically (BR-WL-3); staff can
 * offer a free seat to anyone waiting, in any order (BR-WL-4, shown only while a seat is free), and
 * remove an entry.
 */
export default function SessionWaitlist() {
  const { sessionId } = useLocalSearchParams<{ sessionId: string }>();
  const { m, f, errorMessage } = useI18n();
  const fmt = useFormat();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<Filter>('waiting');
  const query = filter === 'all' ? {} : { status: filter };
  const entries = useInfiniteQuery({
    queryKey: apiKey('/v1/sessions/{sessionId}/waitlist-entries', { path: { sessionId }, query }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/sessions/{sessionId}/waitlist-entries', { params: { path: { sessionId }, query: { ...query, cursor: pageParam, limit: 50 } } })),
    getNextPageParam: nextCursor,
  });
  const list = flattenPages(entries.data?.pages);
  const activityId = list[0]?.activity.id;
  const sessions = useInfiniteQuery({
    queryKey: apiKey('/v1/activities/{activityId}/sessions', { path: { activityId: activityId ?? '' }, query: {} }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/activities/{activityId}/sessions', { params: { path: { activityId: activityId! }, query: { cursor: pageParam, limit: 50 } } })),
    getNextPageParam: nextCursor,
    enabled: !!activityId,
  });
  const free = flattenPages(sessions.data?.pages).find((s) => s.id === sessionId)?.availableSeats ?? 0;

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/sessions/{sessionId}/waitlist-entries') }),
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/activities/{activityId}/sessions') }),
    ]);
  const offer = useMutation({
    mutationFn: (e: Entry) => unwrap(api.POST('/v1/waitlist-entries/{entryId}/offer', { params: { path: { entryId: e.id } } })),
    onSuccess: refresh,
    onError: (e) => Alert.alert(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (e: Entry) => unwrap(api.DELETE('/v1/waitlist-entries/{entryId}', { params: { path: { entryId: e.id } } })),
    onSuccess: refresh,
    onError: (e) => Alert.alert(errorMessage(e)),
  });

  return (
    <Screen>
      <Text size="s" tone="muted">
        {m.sessionWaitlist.lead}
      </Text>
      <Segmented label={m.sessionWaitlist.title} value={filter} onChange={setFilter} options={(['waiting', 'offered', 'all'] as const).map((x) => ({ value: x, label: m.sessionWaitlist.filter[x] }))} />
      {free === 0 && list.some((e) => e.status === 'waiting') ? <Notice text={m.sessionWaitlist.noFreeSeat} /> : null}
      {entries.isPending ? (
        <ActivityIndicator accessibilityLabel={m.common.loading} />
      ) : entries.isError ? (
        <Notice tone="danger" text={errorMessage(entries.error)} />
      ) : list.length === 0 ? (
        <Empty title={m.sessionWaitlist.empty} body={m.sessionWaitlist.emptyBody} />
      ) : (
        list.map((e) => (
          <Card key={e.id} testID="waitlist-person">
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text weight="semibold">{e.user?.displayName ?? ''}</Text>
                {e.status === 'waiting' && e.position ? <Text size="s">{f(m.sessionWaitlist.position, { n: fmt.number(e.position) })}</Text> : null}
                {e.status === 'offered' && e.offerExpiresAt ? <Text size="s">{f(m.sessionWaitlist.offerUntil, { time: fmt.date(e.offerExpiresAt) })}</Text> : null}
              </View>
              <StatusBadge domain="waitlist" status={e.status} />
            </View>
            {e.status === 'waiting' && free > 0 ? <Button title={m.sessionWaitlist.offer} loading={offer.isPending} onPress={() => offer.mutate(e)} testID="waitlist-offer" /> : null}
            {e.status === 'waiting' || e.status === 'offered' ? (
              <Button
                variant="ghost"
                title={m.sessionWaitlist.remove}
                testID="waitlist-remove"
                onPress={() =>
                  Alert.alert(f(m.sessionWaitlist.removeTitle, { name: e.user?.displayName ?? '' }), m.sessionWaitlist.removeBody, [
                    { text: m.common.cancel, style: 'cancel' },
                    { text: m.sessionWaitlist.remove, style: 'destructive', onPress: () => remove.mutate(e) },
                  ])
                }
              />
            ) : null}
          </Card>
        ))
      )}
      <LoadMore query={entries} />
    </Screen>
  );
}

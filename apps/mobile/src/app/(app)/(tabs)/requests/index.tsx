import { apiKey, flattenPages, nextCursor, unwrap, type components } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, View } from 'react-native';
import { Empty, LoadMore } from '@/components/kit';
import { Button, Card, Notice, Screen, Segmented, StatusBadge, Text, TextField } from '@/components/ui';
import { useMyClub } from '@/features/club';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';

type Booking = components['schemas']['BookingView'];
type Filter = 'pending' | 'approved' | 'all';

/**
 * C10 on native, oldest first. Approve and Reject sit inside each request (UX law 10), with no
 * optimistic update. A pending request already holds its seat (BR-BKG-2). Phone numbers appear only
 * when the API returns them, on approved bookings (BR-BKG-9). Each row links to its session roster
 * (C11). Acts on the club chosen in the dashboard's switcher (C02).
 */
export default function Requests() {
  const { m, f, errorMessage } = useI18n();
  const fmt = useFormat();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ session?: string }>();
  const sessionId = params.session && /^[0-9a-f-]{36}$/i.test(params.session) ? params.session : undefined;
  const [filter, setFilter] = useState<Filter>(sessionId ? 'all' : 'pending');
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  // The club chosen in the dashboard's switcher (C02), as everywhere else; not just the first one.
  const clubs = useMyClub();
  const clubId = clubs.club?.id;
  const query = { ...(filter === 'all' ? {} : { status: filter }), ...(sessionId ? { sessionId } : {}) };
  const bookings = useInfiniteQuery({
    queryKey: apiKey('/v1/clubs/{clubId}/bookings', { path: { clubId: clubId ?? '' }, query }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/clubs/{clubId}/bookings', { params: { path: { clubId: clubId! }, query: { ...query, cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
    enabled: !!clubId,
  });
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/bookings') }),
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/sessions/{sessionId}/participants') }),
    ]);
  const approve = useMutation({
    mutationFn: (b: Booking) => unwrap(api.POST('/v1/bookings/{bookingId}/approve', { params: { path: { bookingId: b.id } } })),
    onSuccess: refresh,
    onError: (e) => Alert.alert(errorMessage(e)),
  });
  const reject = useMutation({
    mutationFn: (b: Booking) => unwrap(api.POST('/v1/bookings/{bookingId}/reject', { params: { path: { bookingId: b.id } }, body: {} })),
    onSuccess: refresh,
    onError: (e) => Alert.alert(errorMessage(e)),
  });

  const cancel = useMutation({
    mutationFn: (b: Booking) => unwrap(api.POST('/v1/bookings/{bookingId}/cancel', { params: { path: { bookingId: b.id } }, body: { reason: reason.trim() } })),
    onSuccess: async (_, b) => {
      setCancelling(null);
      setReason('');
      Alert.alert(f(m.requests.cancelled, { name: b.explorer?.displayName ?? '' }));
      await refresh();
    },
    onError: (e) => Alert.alert(errorMessage(e)),
  });

  if (clubs.isPending) return <ActivityIndicator style={{ marginTop: 120 }} accessibilityLabel={m.common.loading} />;
  if (clubs.isError)
    return (
      <Screen edges={[]}>
        <Notice tone="danger" text={errorMessage(clubs.error)} />
      </Screen>
    );
  if (!clubId)
    return (
      <Screen edges={[]}>
        <Empty title={m.states.noClubTitle} body={m.clubNew.lead} action={<Button title={m.clubNew.submit} onPress={() => router.push('/club/new')} />} testID="no-club-title" />
      </Screen>
    );

  const list = flattenPages(bookings.data?.pages);
  return (
    <Screen edges={[]}>
      <Text tone="muted" size="s">
        {m.requests.lead}
      </Text>
      {sessionId ? (
        <Card testID="session-filter" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12 }}>
          <Text weight="semibold" style={{ flex: 1 }}>
            {m.requests.forSession}
          </Text>
          <Button variant="ghost" title={m.requests.allSessions} onPress={() => router.setParams({ session: undefined })} />
        </Card>
      ) : null}
      <Segmented label={m.requests.title} value={filter} onChange={setFilter} options={(['pending', 'approved', 'all'] as const).map((x) => ({ value: x, label: m.requests.filter[x] }))} />
      {bookings.isPending ? (
        <ActivityIndicator />
      ) : bookings.isError ? (
        <Notice tone="danger" text={errorMessage(bookings.error)} />
      ) : list.length === 0 ? (
        <Empty title={m.requests.empty} body={m.requests.emptyBody} />
      ) : (
        list.map((b) => (
          <Card key={b.id} testID="booking-request">
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text weight="semibold" testID="request-name">
                  {b.explorer?.displayName ?? ''}
                </Text>
                <Text size="s">{b.activity.title}</Text>
                <Text size="s">{fmt.sessionTime(b.session.startsAt, b.session.timezone)}</Text>
                <Text size="xs" tone="muted">
                  {f(m.requests.requestedAt, { time: fmt.date(b.createdAt) })}
                </Text>
              </View>
              <StatusBadge domain="booking" status={b.status} />
            </View>
            {b.note ? <Text size="s">{`${m.requests.note}: ${b.note}`}</Text> : null}
            <Text size="s">{`${m.requests.phone}: ${b.explorer?.phone ?? m.requests.phoneHidden}`}</Text>
            {b.status === 'pending' ? (
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Button title={m.requests.approve} style={{ flex: 1 }} loading={approve.isPending && approve.variables?.id === b.id} onPress={() => approve.mutate(b)} testID="booking-approve" />
                <Button
                  variant="secondary"
                  title={m.requests.reject}
                  style={{ flex: 1 }}
                  onPress={() =>
                    Alert.alert(m.requests.rejectTitle, m.requests.rejectBody, [
                      { text: m.common.cancel, style: 'cancel' },
                      { text: m.requests.reject, style: 'destructive', onPress: () => reject.mutate(b) },
                    ])
                  }
                />
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Link href={{ pathname: '/session/[sessionId]', params: { sessionId: b.session.id } }} asChild>
                <Button variant="ghost" title={m.native.openRoster} testID="open-roster" style={{ flex: 1 }} />
              </Link>
              {b.status === 'approved' ? (
                <Button variant="ghost" title={m.requests.cancel} onPress={() => setCancelling(cancelling === b.id ? null : b.id)} testID="booking-cancel" style={{ flex: 1 }} />
              ) : null}
            </View>
            {cancelling === b.id ? (
              <View style={{ gap: 8 }}>
                <Text size="s">{m.requests.cancelBody}</Text>
                <TextField label={m.requests.cancelReason} value={reason} onChangeText={setReason} maxLength={500} testID="booking-cancel-reason" />
                <Button
                  variant="destructive"
                  title={m.requests.cancel}
                  disabled={reason.trim().length < 3}
                  loading={cancel.isPending}
                  onPress={() => cancel.mutate(b)}
                  testID="booking-cancel-confirm"
                />
              </View>
            ) : null}
          </Card>
        ))
      )}
      <LoadMore query={bookings} />
    </Screen>
  );
}

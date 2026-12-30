import { apiKey, flattenPages, nextCursor, unwrap, type components } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, View } from 'react-native';
import { Chip, Empty, LoadMore } from '@/components/kit';
import { Button, Card, Notice, Screen, StatusBadge, Text, TextField } from '@/components/ui';
import { useMyClub } from '@/features/club';
import { Avatar } from '@/features/social';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';

type Booking = components['schemas']['BookingView'];
type Filter = 'pending' | 'approved' | 'all';

/**
 * C10 on native (Stitch), oldest first. Approve and Reject sit inside each request (UX law 10), with
 * no optimistic update. A pending request already holds its seat (BR-BKG-2). Phone numbers appear
 * only when the API returns them, on approved bookings (BR-BKG-9). Each row links to its session
 * roster (C11). Acts on the club chosen in the dashboard's switcher (C02). The status badge shows
 * only where statuses mix: in Pending every row is pending.
 */
export default function Requests() {
  const { m, f, errorMessage, formatRelative } = useI18n();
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
      {sessionId ? (
        <Card testID="session-filter" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12 }}>
          <Text weight="semibold" style={{ flex: 1 }}>
            {m.requests.forSession}
          </Text>
          <Button variant="ghost" title={m.requests.allSessions} onPress={() => router.setParams({ session: undefined })} />
        </Card>
      ) : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel={m.requests.title}>
        {(['pending', 'approved', 'all'] as const).map((x) => (
          <Chip key={x} label={m.requests.filter[x]} active={filter === x} onPress={() => setFilter(x)} />
        ))}
      </ScrollView>
      {bookings.isPending ? (
        <ActivityIndicator />
      ) : bookings.isError ? (
        <Notice tone="danger" text={errorMessage(bookings.error)} />
      ) : list.length === 0 ? (
        <Empty title={m.requests.empty} body={m.requests.emptyBody} />
      ) : (
        list.map((b) => {
          const name = b.explorer?.displayName ?? '';
          return (
            <Card key={b.id} testID="booking-request" style={{ flexDirection: 'row', gap: 14, alignItems: 'flex-start' }}>
              <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <Avatar name={name || '?'} size={44} />
              </View>
              <View style={{ flex: 1, gap: 10 }}>
                <View style={{ gap: 2 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
                    <Text size="l" weight="semibold" testID="request-name" style={{ flex: 1 }}>
                      {name}
                    </Text>
                    <Text size="s" tone="muted" accessibilityLabel={f(m.requests.requestedAt, { time: fmt.date(b.createdAt) })}>
                      {formatRelative(b.createdAt)}
                    </Text>
                  </View>
                  <Text size="s" tone="muted">{`${b.activity.title} · ${fmt.sessionTime(b.session.startsAt, b.session.timezone)}`}</Text>
                </View>
                {filter !== 'pending' ? (
                  <View style={{ alignSelf: 'flex-start' }}>
                    <StatusBadge domain="booking" status={b.status} />
                  </View>
                ) : null}
                {/* One element with its literal "Note:" prefix: the native J4 journey finds the request by it. */}
                {b.note ? <Text size="s" style={{ fontStyle: 'italic' }}>{`${m.requests.note}: ${b.note}`}</Text> : null}
                {/* Above the buttons: J4 tells the alert's Reject from the row's by this line. */}
                <Text size="s" tone="muted">{`${m.requests.phone}: ${b.explorer?.phone ?? m.requests.phoneHidden}`}</Text>
                {b.status === 'pending' ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    <Button title={m.requests.approve} style={{ paddingHorizontal: 24 }} loading={approve.isPending && approve.variables?.id === b.id} onPress={() => approve.mutate(b)} testID="booking-approve" />
                    <Button
                      variant="secondary"
                      title={m.requests.reject}
                      style={{ paddingHorizontal: 24 }}
                      onPress={() =>
                        Alert.alert(m.requests.rejectTitle, m.requests.rejectBody, [
                          { text: m.common.cancel, style: 'cancel' },
                          { text: m.requests.reject, style: 'destructive', onPress: () => reject.mutate(b) },
                        ])
                      }
                    />
                  </View>
                ) : null}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginStart: -20 }}>
                  <Link href={{ pathname: '/session/[sessionId]', params: { sessionId: b.session.id, title: b.activity.title, startsAt: b.session.startsAt, timezone: b.session.timezone } }} asChild>
                    <Button variant="ghost" title={m.native.openRoster} testID="open-roster" />
                  </Link>
                  {b.status === 'approved' ? <Button variant="ghost" title={m.requests.cancel} onPress={() => setCancelling(cancelling === b.id ? null : b.id)} testID="booking-cancel" /> : null}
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
              </View>
            </Card>
          );
        })
      )}
      <LoadMore query={bookings} />
    </Screen>
  );
}

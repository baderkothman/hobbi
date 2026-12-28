import { apiKey, flattenPages, nextCursor, unwrap, type components } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';
import { Empty, LoadMore, OfflineBanner } from '@/components/kit';
import { Button, Card, Notice, Screen, Segmented, StatusBadge, Text } from '@/components/ui';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { participationKey } from '@/features/participation';
import { api } from '@/lib/session';
import { useTheme } from '@/lib/theme';

type Booking = components['schemas']['BookingView'];
type Entry = components['schemas']['WaitlistEntryView'];
type Tab = 'upcoming' | 'past' | 'waitlist';

/** E07 on native: Upcoming opens first (UX law 12), then Past and Waitlist. */
export default function MyBookings() {
  const { m } = useI18n();
  const [tab, setTab] = useState<Tab>('upcoming');
  return (
    <Screen edges={[]}>
      <OfflineBanner />
      <Segmented
        label={m.bookings.title}
        value={tab}
        onChange={setTab}
        options={(['upcoming', 'past', 'waitlist'] as const).map((t) => ({ value: t, label: m.bookings.tabs[t] }))}
      />
      {tab === 'upcoming' ? <NextUp /> : null}
      {tab === 'waitlist' ? <Waitlist /> : <BookingList when={tab} />}
    </Screen>
  );
}

/**
 * What needs attention first (UI-UX plan P1.5): an open waitlist offer with its deadline, and the
 * nearest approved session in the next 48 hours with its ticket.
 */
function NextUp() {
  const { m, f } = useI18n();
  const fmt = useFormat();
  const { colors } = useTheme();
  const upcoming = useQuery({
    queryKey: apiKey('/v1/me/bookings', { query: { when: 'upcoming', limit: 5 } }),
    queryFn: () => unwrap(api.GET('/v1/me/bookings', { params: { query: { when: 'upcoming', limit: 5 } } })),
  });
  const offers = useQuery({
    queryKey: apiKey('/v1/me/waitlist-entries', { query: { active: 'true', limit: 10 } }),
    queryFn: () => unwrap(api.GET('/v1/me/waitlist-entries', { params: { query: { active: 'true', limit: 10 } } })),
  });
  const [now] = useState(() => Date.now());
  const next = upcoming.data?.data.find((b) => b.status === 'approved' && Date.parse(b.session.startsAt) - now < 48 * 3_600_000);
  const offer = offers.data?.data.find((e) => e.status === 'offered' && e.offerExpiresAt && Date.parse(e.offerExpiresAt) > now);
  if (!next && !offer) return null;
  return (
    <View style={{ gap: 10 }} testID="next-up">
      {offer ? (
        <Card style={{ gap: 8, backgroundColor: colors.yellowSoft, borderColor: 'transparent' }} testID="next-up-offer">
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
            <Text weight="semibold" style={{ flexShrink: 1 }}>
              {m.nextUp.offerTitle}
            </Text>
            <StatusBadge domain="waitlist" status="offered" />
          </View>
          <Text size="s">{`${offer.activity.title} · ${fmt.sessionTime(offer.session.startsAt, offer.session.timezone)}`}</Text>
          <Text size="s" weight="semibold" style={{ color: colors.yellowInk }}>
            {f(m.nextUp.offerBody, { time: fmt.date(offer.offerExpiresAt!) })}
          </Text>
          <Button title={m.nextUp.offerAction} onPress={() => router.push({ pathname: '/waitlist/[entryId]', params: { entryId: offer.id } })} testID="next-up-offer-open" />
        </Card>
      ) : null}
      {next ? (
        <Card style={{ gap: 8, borderColor: colors.teal100 }} testID="next-up-booking">
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
            <Text size="xs" weight="semibold" tone="muted">
              {m.nextUp.label}
            </Text>
            <StatusBadge domain="booking" status="approved" />
          </View>
          <Text weight="semibold">{next.activity.title}</Text>
          <Text size="s">{fmt.sessionTime(next.session.startsAt, next.session.timezone)}</Text>
          <Button title={m.nextUp.ticket} onPress={() => router.push({ pathname: '/booking/[bookingId]/ticket', params: { bookingId: next.id } })} testID="next-up-ticket" />
        </Card>
      ) : null}
    </View>
  );
}

function BookingList({ when }: { when: 'upcoming' | 'past' }) {
  const { m, errorMessage } = useI18n();
  const query = { when };
  const bookings = useInfiniteQuery({
    queryKey: apiKey('/v1/me/bookings', { query }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/me/bookings', { params: { query: { ...query, cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
  });
  const list = flattenPages(bookings.data?.pages);
  if (bookings.isPending) return <ActivityIndicator accessibilityLabel={m.common.loading} />;
  if (bookings.isError) return <Notice tone="danger" text={errorMessage(bookings.error)} />;
  if (list.length === 0)
    return when === 'upcoming' ? (
      <Empty title={m.bookings.empty} body={m.bookings.emptyBody} action={<Button title={m.bookings.find} onPress={() => router.navigate('/discover')} />} />
    ) : (
      <Empty title={m.bookings.pastEmpty} />
    );
  return (
    <View style={{ gap: 10 }}>
      {list.map((b) => (
        <Row key={b.id} booking={b} />
      ))}
      <LoadMore query={bookings} />
    </View>
  );
}

function Row({ booking: b }: { booking: Booking }) {
  const { colors } = useTheme();
  const fmt = useFormat();
  return (
    <Link href={{ pathname: '/booking/[bookingId]', params: { bookingId: b.id } }} asChild>
      <Pressable
        accessibilityRole="link"
        testID="my-booking"
        style={({ pressed }) => [styles.row, { backgroundColor: colors.surface, borderColor: colors.line, opacity: pressed ? 0.85 : 1 }]}
      >
        <View style={{ flex: 1, gap: 2 }}>
          <Text size="l" weight="bold">{b.activity.title}</Text>
          <Text size="s" tone="muted" numberOfLines={1}>
            {b.club.name}
          </Text>
          <Text size="s" weight="semibold">{fmt.sessionTime(b.session.startsAt, b.session.timezone)}</Text>
          {b.session.location ? <Text size="s" tone="muted">{b.session.location.city}</Text> : null}
        </View>
        <StatusBadge domain="booking" status={b.status} />
      </Pressable>
    </Link>
  );
}

function Waitlist() {
  const { m, f, errorMessage } = useI18n();
  const fmt = useFormat();
  const queryClient = useQueryClient();
  const query = { active: 'true' } as const;
  const entries = useInfiniteQuery({
    queryKey: apiKey('/v1/me/waitlist-entries', { query }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/me/waitlist-entries', { params: { query: { ...query, cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
  });
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/me/waitlist-entries') }),
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/me/bookings') }),
      queryClient.invalidateQueries({ queryKey: participationKey }),
    ]);
  const onError = (e: unknown) => Alert.alert(errorMessage(e));
  const accept = useMutation({
    mutationFn: (e: Entry) => unwrap(api.POST('/v1/waitlist-entries/{entryId}/accept', { params: { path: { entryId: e.id } } })),
    onSuccess: async () => {
      Alert.alert(m.bookings.accepted);
      await refresh();
    },
    onError,
  });
  const decline = useMutation({
    mutationFn: (e: Entry) => unwrap(api.POST('/v1/waitlist-entries/{entryId}/decline', { params: { path: { entryId: e.id } } })),
    onSuccess: refresh,
    onError,
  });
  const leave = useMutation({
    mutationFn: (e: Entry) => unwrap(api.DELETE('/v1/waitlist-entries/{entryId}', { params: { path: { entryId: e.id } } })),
    onSuccess: refresh,
    onError,
  });
  const list = flattenPages(entries.data?.pages);
  if (entries.isPending) return <ActivityIndicator accessibilityLabel={m.common.loading} />;
  if (entries.isError) return <Notice tone="danger" text={errorMessage(entries.error)} />;
  if (list.length === 0) return <Empty title={m.bookings.waitlistEmpty} />;
  return (
    <View style={{ gap: 10 }}>
      {list.map((e) => (
        <Card key={e.id} style={{ gap: 8 }} testID="waitlist-entry">
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
            <Pressable
              accessibilityRole="link"
              onPress={() => router.push({ pathname: '/waitlist/[entryId]', params: { entryId: e.id, session: e.session.id } })}
              testID="waitlist-open"
              style={{ flex: 1, gap: 2 }}
            >
              <Text weight="semibold">{e.activity.title}</Text>
              <Text size="s">{fmt.sessionTime(e.session.startsAt, e.session.timezone)}</Text>
              {e.status === 'waiting' && e.position ? (
                <Text size="s" tone="muted">
                  {f(m.bookings.position, { n: fmt.number(e.position) })}
                </Text>
              ) : null}
              {e.status === 'offered' && e.offerExpiresAt ? (
                <Text size="s" weight="semibold">
                  {f(m.bookings.offerExpires, { time: fmt.date(e.offerExpiresAt) })}
                </Text>
              ) : null}
            </Pressable>
            <StatusBadge domain="waitlist" status={e.status} />
          </View>
          {e.status === 'offered' ? (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button title={m.bookings.accept} loading={accept.isPending && accept.variables?.id === e.id} disabled={accept.isPending || decline.isPending} onPress={() => accept.mutate(e)} style={{ flex: 1 }} />
              <Button variant="secondary" title={m.bookings.decline} loading={decline.isPending && decline.variables?.id === e.id} disabled={accept.isPending || decline.isPending} onPress={() => decline.mutate(e)} style={{ flex: 1 }} />
            </View>
          ) : e.status === 'waiting' ? (
            <Button
              variant="ghost"
              title={m.bookings.leave}
              onPress={() =>
                Alert.alert(m.bookings.leave, m.bookings.leaveBody, [
                  { text: m.common.cancel, style: 'cancel' },
                  { text: m.bookings.leave, style: 'destructive', onPress: () => leave.mutate(e) },
                ])
              }
            />
          ) : null}
        </Card>
      ))}
      <LoadMore query={entries} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, minHeight: 64 },
});

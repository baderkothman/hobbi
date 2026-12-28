import { ApiError, apiKey, flattenPages, idempotencyKey, nextCursor, unwrap, type components } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Cover, Empty, VerifiedMark } from '@/components/kit';
import { Button, Card, Notice, StatusBadge, Text, TextField } from '@/components/ui';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { ParticipationBadge, ParticipationPanel, participationAction, participationKey, useParticipation } from '@/features/participation';
import { ClubReviews } from '@/features/reviews';
import { ReportButton } from '@/features/safety';
import { api, useMe } from '@/lib/session';
import { shadowStyle, useTheme } from '@/lib/theme';

type Session = components['schemas']['ActivitySessionView'];
type Booking = components['schemas']['BookingView'];

/**
 * E03 + E04 on native. A few facts first (UX law 4); club approval is explained once, in the request
 * sheet (UX law 5). No optimistic booking: Pending shows only after the API answers. The request bar
 * shows the explorer's own server state and one next action (`participationAction`, UI-UX plan P1.1).
 */
export default function ActivityScreen() {
  const { activityId } = useLocalSearchParams<{ activityId: string }>();
  const { m, f, errorMessage } = useI18n();
  const { colors, explorer, scheme } = useTheme();
  const fmt = useFormat();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const me = useMe();
  const isExplorer = me.data?.accountType === 'explorer';
  const params = { path: { activityId } };
  const activity = useQuery({ queryKey: apiKey('/v1/activities/{activityId}', params), queryFn: () => unwrap(api.GET('/v1/activities/{activityId}', { params })) });
  const [now] = useState(() => new Date().toISOString());
  const sessionQuery = { from: now };
  const sessions = useInfiniteQuery({
    queryKey: apiKey('/v1/activities/{activityId}/sessions', { ...params, query: sessionQuery }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/activities/{activityId}/sessions', { params: { ...params, query: { ...sessionQuery, cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
  });
  const list = flattenPages(sessions.data?.pages).filter((s) => s.status === 'scheduled');
  const [selected, setSelected] = useState<string | null>(null);
  const session: Session | undefined = list.find((s) => s.id === selected) ?? list[0];
  const mine = useParticipation(list.map((s) => s.id));
  const stateOf = (s: Session) => participationAction({ availableSeats: s.availableSeats ?? 0 }, mine.get(s.id));
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [sent, setSent] = useState<Booking | null>(null);
  const key = useRef(idempotencyKey());

  const refreshSessions = () => queryClient.invalidateQueries({ queryKey: apiKey('/v1/activities/{activityId}/sessions') });
  const book = useMutation({
    mutationFn: () =>
      unwrap(
        api.POST('/v1/sessions/{sessionId}/bookings', {
          params: { path: { sessionId: session!.id } },
          body: note.trim() ? { note: note.trim() } : {},
          headers: { 'Idempotency-Key': key.current },
        }),
      ),
    onSuccess: async (booking) => {
      setSent(booking);
      key.current = idempotencyKey();
      await Promise.all([
        refreshSessions(),
        queryClient.invalidateQueries({ queryKey: apiKey('/v1/me/bookings') }),
        queryClient.invalidateQueries({ queryKey: participationKey }),
      ]);
    },
    onError: async (e) => {
      if (e instanceof ApiError && e.code === 'SESSION_FULL') await refreshSessions();
    },
  });
  const waitlist = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/sessions/{sessionId}/waitlist-entries', { params: { path: { sessionId: session!.id } } })),
    onSuccess: async () => {
      Alert.alert(m.activity.joinedWaitlist);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: apiKey('/v1/me/waitlist-entries') }),
        queryClient.invalidateQueries({ queryKey: participationKey }),
      ]);
    },
    onError: (e) => Alert.alert(errorMessage(e)),
  });

  if (activity.isPending) return <ActivityIndicator style={{ marginTop: 120 }} accessibilityLabel={m.common.loading} />;
  if (activity.isError)
    return (
      <View style={{ padding: 16, paddingTop: 120, gap: 12 }}>
        {activity.error instanceof ApiError && activity.error.failure.kind === 'not_found' ? (
          <Empty title={m.activity.unavailable} />
        ) : (
          <>
            <Notice tone="danger" text={errorMessage(activity.error)} />
            <Button variant="secondary" title={m.common.retry} onPress={() => void activity.refetch()} />
          </>
        )}
      </View>
    );
  const a = activity.data;

  const fact = (label: string, value: string, sub?: string) => (
    <Card style={{ flex: 1, minWidth: 140, gap: 2, padding: 12 }}>
      <Text size="xs" tone="muted">
        {label}
      </Text>
      <Text weight="semibold">{value}</Text>
      {sub ? (
        <Text size="xs" tone="muted">
          {sub}
        </Text>
      ) : null}
    </Card>
  );

  const action = () => {
    if (!isExplorer) return <Text tone="muted">{m.activity.clubsCantBook}</Text>;
    if (!session) return null;
    return (
      <ParticipationPanel
        state={stateOf(session)}
        clubName={a.club.name}
        onRequest={() => {
          setSent(null);
          book.reset();
          setOpen(true);
        }}
        onJoinWaitlist={() => waitlist.mutate()}
        joining={waitlist.isPending}
      />
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Stack.Screen options={{ title: a.title }} />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ padding: explorer ? 20 : 16, gap: 16, paddingBottom: 160 + insets.bottom }}>
        <View style={{ borderRadius: explorer ? 12 : 28, overflow: 'hidden' }}>
          <Cover activity={a} height={explorer ? 224 : 200} />
        </View>
        <View style={{ gap: 6 }}>
          <Text size="2xl" weight="bold" accessibilityRole="header" testID="activity-title">
            {a.title}
          </Text>
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <Pressable accessibilityRole="link" onPress={() => router.push({ pathname: '/clubs/[clubId]', params: { clubId: a.club.id } })} hitSlop={8} testID="activity-club">
              <Text tone="accent" weight="semibold">
                {a.club.name}
              </Text>
            </Pressable>
            {a.club.verified ? <VerifiedMark explain /> : null}
          </View>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {session ? fact(m.activity.when, fmt.sessionTime(session.startsAt, session.timezone), f(m.ui.localTime, { tz: session.timezone })) : null}
          {a.location ? fact(m.activity.where, a.location.name, a.location.city) : null}
          {fact(m.activity.price, fmt.money(a.price), m.activity.payNote)}
        </View>
        <View style={{ gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel={m.activity.sessions}>
          <Text size="l" weight="semibold" accessibilityRole="header">
            {m.activity.sessions}
          </Text>
          {sessions.isPending ? (
            <ActivityIndicator />
          ) : list.length === 0 ? (
            <Text tone="muted">{m.activity.noSessions}</Text>
          ) : (
            list.map((s) => {
              const on = s.id === session?.id;
              const left = s.availableSeats ?? 0;
              const st = stateOf(s);
              return (
                <Pressable
                  key={s.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  onPress={() => setSelected(s.id)}
                  testID="session-option"
                  style={[styles.session, { backgroundColor: colors.surface, borderColor: on ? colors.primary : colors.line, borderWidth: on ? 2 : 1 }]}
                >
                  <Text weight="medium" style={{ flexShrink: 1 }}>
                    {fmt.sessionTime(s.startsAt, s.timezone)}
                  </Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    {st.badge ? <ParticipationBadge state={st} /> : null}
                    <Text size="s" weight="semibold" tone={left <= 3 ? 'danger' : 'ink'}>
                      {fmt.seats(left)}
                    </Text>
                  </View>
                </Pressable>
              );
            })
          )}
        </View>
        {a.description ? (
          <View style={{ gap: 6 }}>
            <Text size="l" weight="semibold" accessibilityRole="header">
              {m.activity.about}
            </Text>
            <Text>{a.description}</Text>
          </View>
        ) : null}
        <ClubReviews clubId={a.club.id} limit={3} title={m.publicReviews.title} />
        {isExplorer ? <ReportButton targetType="activity" targetId={a.id} testID="activity-report" /> : null}
      </ScrollView>

      <View style={[styles.bar, shadowStyle(scheme, 2), { backgroundColor: colors.surface, borderColor: colors.line }, explorer && { borderRadius: 12, borderWidth: 1 }, { bottom: Math.max(insets.bottom, 12) }]}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <Text size="xl" weight="bold">
            {fmt.money(a.price)}
          </Text>
          {session ? (
            <Text size="s" weight="semibold" tone={(session.availableSeats ?? 0) <= 3 ? 'danger' : 'ink'}>
              {fmt.seats(session.availableSeats)}
            </Text>
          ) : null}
        </View>
        {action()}
      </View>

      <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setOpen(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: colors.bg }}>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 20, gap: 16 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
            {sent ? (
              <View style={{ gap: 12, alignItems: 'center', paddingTop: 24 }} testID="booking-sent">
                <Text size="2xl" weight="semibold" accessibilityRole="header">
                  {m.activity.sentTitle}
                </Text>
                <Text tone="muted" style={{ textAlign: 'center' }}>
                  {f(m.activity.sentBody, { club: a.club.name })}
                </Text>
                <StatusBadge domain="booking" status={sent.status} />
                <Button
                  title={m.activity.viewBooking}
                  style={{ alignSelf: 'stretch' }}
                  testID="view-booking"
                  onPress={() => {
                    setOpen(false);
                    router.push({ pathname: '/booking/[bookingId]', params: { bookingId: sent.id } });
                  }}
                />
              </View>
            ) : (
              <>
                <Text size="2xl" weight="bold" accessibilityRole="header">{m.activity.sheetTitle}</Text>
                <Card style={{ gap: 8 }}>
                  <Text size="l" weight="bold">{a.title}</Text>
                  <Text size="s" tone="muted">{a.club.name}</Text>
                  {session ? <Text weight="semibold">{fmt.sessionTime(session.startsAt, session.timezone)}</Text> : null}
                  {a.location ? <Text size="s" tone="muted">{[a.location.name, a.location.city].join(' · ')}</Text> : null}
                  <View style={{ borderTopWidth: 1, borderColor: colors.line, paddingTop: 8, flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                    <Text>{m.activity.price}</Text>
                    <Text weight="bold">{fmt.money(a.price)}</Text>
                  </View>
                </Card>
                {book.error ? <Notice tone="danger" text={errorMessage(book.error)} /> : null}
                {book.error instanceof ApiError && book.error.code === 'WAITLIST_OFFER_PENDING' ? (
                  <Button
                    variant="secondary"
                    title={m.offer.viewWaitlist}
                    onPress={() => {
                      setOpen(false);
                      router.navigate('/bookings');
                    }}
                  />
                ) : null}
                <TextField label={m.activity.note} value={note} onChangeText={setNote} maxLength={500} multiline placeholder={m.activity.notePlaceholder} testID="booking-note" style={{ minHeight: 96, textAlignVertical: 'top', paddingTop: 12 }} />
                <Card style={{ gap: 4 }}>
                  <Text weight="semibold">{m.activity.next}</Text>
                  <Text size="s">{f(m.activity.nextBody, { club: a.club.name })}</Text>
                </Card>
              </>
            )}
          </ScrollView>
          {!sent ? (
            <View style={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: Math.max(insets.bottom, 12), gap: 4, borderTopWidth: 1, borderColor: colors.line, backgroundColor: colors.surface }}>
              <Button title={m.activity.send} loading={book.isPending} disabled={!session} onPress={() => book.mutate()} testID="send-booking" />
              <Button variant="ghost" title={m.common.cancel} onPress={() => setOpen(false)} />
            </View>
          ) : null}
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  session: { minHeight: 56, borderRadius: 14, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  bar: { position: 'absolute', left: 12, right: 12, borderRadius: 28, borderWidth: StyleSheet.hairlineWidth, padding: 14, gap: 10 },
});

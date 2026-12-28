import { ApiError, apiKey, flattenPages, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, Pressable, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { QueryState } from '@/components/kit';
import { Button, Card, Notice, Screen, StatusBadge, Text, TextField } from '@/components/ui';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { SessionAnnouncements } from '@/features/announcements';
import { apiBaseUrl } from '@/lib/env';
import { saveTextFile } from '@/lib/save-file';
import { api, getAccessToken } from '@/lib/session';
import { useTheme } from '@/lib/theme';

/**
 * E08 on native: what happens next, the ticket and a calendar file once approved, the club's
 * announcements for the session, cancel, and a review after the session
 * ends. "Add to calendar" stays on the web for now (no sharing module in the app; see the test docs).
 * The API decides review eligibility (BR-REV-1).
 */
export default function BookingScreen() {
  const { bookingId } = useLocalSearchParams<{ bookingId: string }>();
  const { m, f, errorMessage } = useI18n();
  const fmt = useFormat();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const [now] = useState(() => Date.now());
  const params = { path: { bookingId } };
  const booking = useQuery({ queryKey: apiKey('/v1/bookings/{bookingId}', params), queryFn: () => unwrap(api.GET('/v1/bookings/{bookingId}', { params })) });
  const cancel = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/bookings/{bookingId}/cancel', { params, body: {} })),
    onSuccess: async () => {
      Alert.alert(m.booking.cancelled);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: apiKey('/v1/bookings/{bookingId}') }),
        queryClient.invalidateQueries({ queryKey: apiKey('/v1/me/bookings') }),
      ]);
    },
    onError: (e) => Alert.alert(errorMessage(e)),
  });
  const calendar = useMutation({
    mutationFn: async () => {
      // A cheap call first so an expired access token is refreshed before the raw fetch.
      await api.GET('/v1/me');
      const res = await fetch(`${apiBaseUrl()}/v1/bookings/${bookingId}/calendar.ics`, { headers: { authorization: `Bearer ${getAccessToken() ?? ''}` } });
      if (!res.ok) throw new Error(String(res.status));
      const saved = await saveTextFile('hobbi-booking.ics', 'text/calendar', await res.text());
      if (saved && Platform.OS === 'android') Alert.alert(m.booking.calendarSaved);
    },
    onError: (e) => Alert.alert(errorMessage(e)),
  });

  return (
    <Screen>
      <QueryState query={booking}>
        {(b) => {
          const ended = new Date(b.session.endsAt).getTime() < now;
          const live = b.status === 'pending' || b.status === 'approved';
          return (
            <>
              <Stack.Screen options={{ title: b.activity.title }} />
              <Card>
                <View testID="booking-status">
                  <StatusBadge domain="booking" status={b.status} />
                </View>
                <View style={{ gap: 4 }}>
                  <Text size="2xl" weight="bold" accessibilityRole="header">{b.activity.title}</Text>
                  <Text tone="muted">{b.club.name}</Text>
                </View>
                <Text weight="semibold">{fmt.sessionTime(b.session.startsAt, b.session.timezone)}</Text>
                {b.session.location ? <Text size="s">{`${b.session.location.name}, ${b.session.location.city}`}</Text> : null}
                {b.status === 'pending' ? <Notice text={f(m.activity.nextBody, { club: b.club.name })} /> : null}
                {b.reason ? (
                  <View style={{ gap: 2 }}>
                    <Text size="s" weight="semibold">
                      {m.booking.clubReason}
                    </Text>
                    <Text size="s">{b.reason}</Text>
                  </View>
                ) : null}
              </Card>

              {b.status === 'approved' && !ended ? (
                <>
                  {b.ticketAvailable ? (
                    <Link href={{ pathname: '/booking/[bookingId]/ticket', params: { bookingId: b.id } }} asChild>
                      <Button title={m.booking.ticket} testID="show-ticket" />
                    </Link>
                  ) : null}
                  <Button variant="secondary" title={m.booking.calendar} loading={calendar.isPending} onPress={() => calendar.mutate()} testID="booking-calendar" />
                </>
              ) : null}

              <SessionAnnouncements sessionId={b.session.id} />
              <Card>
                <Text size="l" weight="bold" accessibilityRole="header">{m.booking.timeline}</Text>
                <View style={{ borderStartWidth: 2, borderColor: colors.line, paddingStart: 12, gap: 10 }}>
                  <Text size="s">{f(m.booking.requested, { time: fmt.date(b.createdAt) })}</Text>
                  {b.decidedAt ? <Text size="s">{f(m.booking.decided, { time: fmt.date(b.decidedAt) })}</Text> : null}
                  {b.cancelledAt ? <Text size="s">{f(m.booking.cancelledAt, { time: fmt.date(b.cancelledAt) })}</Text> : null}
                </View>
              </Card>

              {b.status === 'approved' && ended ? <Review bookingId={b.id} activityId={b.activity.id} startsAt={b.session.startsAt} /> : null}

              {live && !ended ? (
                <Button
                  variant="destructive"
                  title={m.booking.cancel}
                  style={{ alignSelf: 'flex-start' }}
                  loading={cancel.isPending}
                  onPress={() =>
                    Alert.alert(m.booking.cancelTitle, m.booking.cancelBody, [
                      { text: m.common.cancel, style: 'cancel' },
                      { text: m.booking.cancel, style: 'destructive', onPress: () => cancel.mutate() },
                    ])
                  }
                />
              ) : null}
            </>
          );
        }}
      </QueryState>
    </Screen>
  );
}

function Star({ on }: { on: boolean }) {
  const { colors } = useTheme();
  return (
    <Svg width={32} height={32} viewBox="0 0 24 24">
      <Path
        d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z"
        fill={on ? colors.primary : 'none'}
        stroke={on ? colors.primary : colors.muted}
        strokeWidth={1.6}
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/** One review per booking, final once posted (Q-14). An existing one is found in /me/reviews (G-18). */
function Review({ bookingId, activityId, startsAt }: { bookingId: string; activityId: string; startsAt: string }) {
  const { m, f, errorMessage } = useI18n();
  const queryClient = useQueryClient();
  const [rating, setRating] = useState(0);
  const [body, setBody] = useState('');
  const mine = useInfiniteQuery({
    queryKey: apiKey('/v1/me/reviews'),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/me/reviews', { params: { query: { cursor: pageParam, limit: 100 } } })),
    getNextPageParam: () => undefined,
  });
  const existing = flattenPages(mine.data?.pages).find((r) => r.activity?.id === activityId && new Date(r.sessionStartsAt).getTime() === new Date(startsAt).getTime());
  const post = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/bookings/{bookingId}/review', { params: { path: { bookingId } }, body: body.trim() ? { rating, body: body.trim() } : { rating } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: apiKey('/v1/me/reviews') }),
    onError: async (e) => {
      if (e instanceof ApiError && e.code === 'REVIEW_EXISTS') await queryClient.invalidateQueries({ queryKey: apiKey('/v1/me/reviews') });
    },
  });
  if (mine.isPending) return null;
  if (existing)
    return (
      <Card testID="review-posted">
        <Text weight="semibold">{m.booking.review}</Text>
        <Text>{f(m.booking.stars, { n: String(existing.rating) })}</Text>
        {existing.body ? <Text>{existing.body}</Text> : null}
      </Card>
    );
  if (post.error instanceof ApiError && post.error.code === 'REVIEW_NOT_ALLOWED') return <Notice text={errorMessage(post.error)} />;
  return (
    <Card testID="review-form">
      <Text size="l" weight="semibold" accessibilityRole="header">
        {m.booking.review}
      </Text>
      <Text size="s" tone="muted">
        {m.booking.reviewLead}
      </Text>
      <View style={{ flexDirection: 'row', gap: 4 }} accessibilityRole="radiogroup" accessibilityLabel={m.booking.rating}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Pressable
            key={n}
            accessibilityRole="radio"
            accessibilityState={{ checked: rating === n }}
            accessibilityLabel={f(m.booking.stars, { n: String(n) })}
            onPress={() => setRating(n)}
            testID={`star-${n}`}
            style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
          >
            <Star on={n <= rating} />
          </Pressable>
        ))}
      </View>
      <TextField label={m.booking.reviewBody} value={body} onChangeText={setBody} maxLength={2000} multiline testID="review-body" style={{ minHeight: 96, textAlignVertical: 'top', paddingTop: 12 }} />
      {post.error ? <Notice tone="danger" text={errorMessage(post.error)} /> : null}
      <Button title={m.booking.submitReview} disabled={rating === 0} loading={post.isPending} onPress={() => post.mutate()} testID="post-review" />
    </Card>
  );
}

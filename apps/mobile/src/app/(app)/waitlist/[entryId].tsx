import { ApiError, apiKey, unwrap, type components } from '@hobbi/api-client';
import { intlLocale } from '@hobbi/i18n';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, View } from 'react-native';
import { Empty } from '@/components/kit';
import { Button, Card, Notice, Screen, StatusBadge, Text } from '@/components/ui';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';
import { useTheme } from '@/lib/theme';

type Entry = components['schemas']['WaitlistEntryView'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function useRemaining(until: string | null | undefined): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!until) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [until]);
  if (!until) return null;
  return Math.max(0, new Date(until).getTime() - now);
}

/**
 * E10 on native, matching the web screen: a live countdown to `offerExpiresAt`, Accept (opens the new
 * booking, which the club still reviews) or Decline, and one "offer ended" state for the clock
 * running out, `status: expired` and `OFFER_EXPIRED` on accept. Loaded from `waitlists.listMine`
 * (no single-entry endpoint, G-19), filtered by session when the link carries it.
 */
export default function Offer() {
  const params = useLocalSearchParams<{ entryId: string; session?: string }>();
  const entryId = params.entryId;
  const sessionId = params.session && UUID.test(params.session) ? params.session : undefined;
  const { m, f, locale, errorMessage } = useI18n();
  const { colors } = useTheme();
  const fmt = useFormat();
  const queryClient = useQueryClient();
  const query = { ...(sessionId ? { sessionId } : {}), limit: 100 };
  const entries = useQuery({ queryKey: apiKey('/v1/me/waitlist-entries', { query }), queryFn: () => unwrap(api.GET('/v1/me/waitlist-entries', { params: { query } })) });
  const entry: Entry | undefined = entries.data?.data.find((e) => e.id === entryId);
  const remaining = useRemaining(entry?.status === 'offered' ? entry.offerExpiresAt : null);
  const [expiredByServer, setExpiredByServer] = useState(false);
  const tag = intlLocale(locale);
  const unit = (n: number, u: 'hour' | 'minute' | 'second') => new Intl.NumberFormat(tag, { style: 'unit', unit: u, unitDisplay: 'short' }).format(n);
  const duration = (ms: number) => {
    const t = Math.ceil(ms / 1000);
    const h = Math.floor(t / 3600);
    const mi = Math.floor((t % 3600) / 60);
    return h > 0 ? `${unit(h, 'hour')} ${unit(mi, 'minute')}` : mi > 0 ? `${unit(mi, 'minute')} ${unit(t % 60, 'second')}` : unit(t % 60, 'second');
  };

  const refresh = () =>
    Promise.all([queryClient.invalidateQueries({ queryKey: apiKey('/v1/me/waitlist-entries') }), queryClient.invalidateQueries({ queryKey: apiKey('/v1/me/bookings') })]);
  const accept = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/waitlist-entries/{entryId}/accept', { params: { path: { entryId } } })),
    onSuccess: async (booking) => {
      await refresh();
      router.replace({ pathname: '/booking/[bookingId]', params: { bookingId: booking.id } });
    },
    onError: async (e) => {
      if (e instanceof ApiError && e.code === 'OFFER_EXPIRED') setExpiredByServer(true);
      else Alert.alert(errorMessage(e));
      await refresh();
    },
  });
  const decline = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/waitlist-entries/{entryId}/decline', { params: { path: { entryId } } })),
    onSuccess: refresh,
    onError: (e) => Alert.alert(errorMessage(e)),
  });

  const toWaitlist = () => router.navigate('/bookings');
  if (entries.isPending) return <ActivityIndicator style={{ marginTop: 120 }} accessibilityLabel={m.common.loading} />;
  if (entries.isError)
    return (
      <Screen>
        <Notice tone="danger" text={errorMessage(entries.error)} />
      </Screen>
    );
  if (!entry)
    return (
      <Screen>
        <Empty title={m.offer.notFound} action={<Button variant="secondary" title={m.offer.viewWaitlist} onPress={toWaitlist} />} />
      </Screen>
    );

  const expired = entry.status === 'expired' || expiredByServer || (entry.status === 'offered' && remaining === 0);
  const toActivity = () => router.push({ pathname: '/activity/[activityId]', params: { activityId: entry.activity.id } });
  const end = (title: string, body?: string, action?: ReactNode) => (
    <Card testID="offer-end">
      <Text size="xl" weight="semibold" accessibilityRole="header">
        {title}
      </Text>
      {body ? <Text>{body}</Text> : null}
      {action}
    </Card>
  );

  return (
    <Screen>
      <Stack.Screen options={{ title: m.offer.title }} />
      <Card style={{ gap: 8 }}>
        <StatusBadge domain="waitlist" status={expired ? 'expired' : entry.status} />
        <Text size="2xl" weight="bold" accessibilityRole="header">{entry.activity.title}</Text>
        <Text tone="muted">{entry.club.name}</Text>
        <Text weight="semibold">{fmt.sessionTime(entry.session.startsAt, entry.session.timezone)}</Text>
        {entry.session.location ? <Text size="s" tone="muted">{[entry.session.location.name, entry.session.location.city].join(' · ')}</Text> : null}
      </Card>
      {expired ? (
        end(m.offer.expiredTitle, m.offer.expiredBody, <Button variant="secondary" title={m.offer.viewActivity} onPress={toActivity} />)
      ) : entry.status === 'offered' ? (
        <Card testID="offer-open">
          <Text>{m.offer.lead}</Text>
          <View style={{ backgroundColor: colors.tealSoft, borderRadius: 12, padding: 14, gap: 4 }}>
            <Text size="xl" weight="bold" tone="accent" accessibilityRole="timer" testID="offer-countdown">
              {f(m.offer.timeLeft, { time: duration(remaining ?? 0) })}
            </Text>
            {entry.offerExpiresAt ? <Text size="s">{f(m.offer.expiresAt, { time: fmt.date(entry.offerExpiresAt) })}</Text> : null}
          </View>
          <Button title={m.offer.accept} loading={accept.isPending} disabled={decline.isPending} onPress={() => accept.mutate()} testID="offer-accept" />
          <Button
            variant="secondary"
            title={m.offer.decline}
            loading={decline.isPending}
            disabled={accept.isPending}
            testID="offer-decline"
            onPress={() =>
              Alert.alert(m.offer.declineTitle, m.offer.declineBody, [
                { text: m.common.cancel, style: 'cancel' },
                { text: m.offer.decline, style: 'destructive', onPress: () => decline.mutate() },
              ])
            }
          />
        </Card>
      ) : entry.status === 'accepted' ? (
        end(
          m.offer.acceptedTitle,
          m.offer.acceptedBody,
          entry.bookingId ? <Button title={m.offer.viewBooking} onPress={() => router.push({ pathname: '/booking/[bookingId]', params: { bookingId: entry.bookingId! } })} /> : null,
        )
      ) : entry.status === 'waiting' ? (
        end(m.offer.waitingTitle, entry.position ? f(m.bookings.position, { n: fmt.number(entry.position) }) : undefined, <Button variant="secondary" title={m.offer.viewWaitlist} onPress={toWaitlist} />)
      ) : (
        end(entry.status === 'declined' ? m.offer.declinedTitle : entry.status === 'left' ? m.offer.leftTitle : m.offer.removedTitle, undefined, <Button variant="secondary" title={m.offer.viewActivity} onPress={toActivity} />)
      )}
    </Screen>
  );
}

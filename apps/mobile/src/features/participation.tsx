import { apiKey, participationAction, participationBatches, unwrap, type Participation, type ParticipationState } from '@hobbi/api-client';
import { useQueries } from '@tanstack/react-query';
import { router } from 'expo-router';
import { View } from 'react-native';
import { AttendedBadge, Button, StatusBadge, Text } from '@/components/ui';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api, useMe } from '@/lib/session';

/** Prefix for invalidating every participation read after a booking or waitlist change. */
export const participationKey = apiKey('/v1/me/participation');

/**
 * The explorer's own state on these sessions, keyed by session id (UI-UX plan P0.1). Pass each
 * independently growing list as its own group (see `participationBatches`).
 */
export function useParticipation(...groups: (readonly string[])[]): Map<string, Participation> {
  const me = useMe();
  const enabled = me.data?.accountType === 'explorer';
  // One read per batch of at most 50 ids (the API's cap), so every card on every loaded page gets its state.
  return useQueries({
    queries: participationBatches(groups).map((ids) => ({
      queryKey: apiKey('/v1/me/participation', { query: { sessionId: ids } }),
      queryFn: () => unwrap(api.GET('/v1/me/participation', { params: { query: { sessionId: ids } } })),
      enabled,
      staleTime: 0,
    })),
    combine: (results) => new Map(results.flatMap((r) => (r.data?.data ?? []).map((p) => [p.sessionId, p] as const))),
  });
}

/** The badge's words without its glyph, for labels that replace the badge for screen readers. */
export function useParticipationLabel(): (state: ParticipationState) => string | undefined {
  const { catalog } = useI18n();
  return (state) => {
    const b = state.badge;
    if (!b) return undefined;
    if (b.domain === 'attended') return catalog.status.attended;
    return (catalog.status[b.domain] as Record<string, string>)[b.status] ?? b.status;
  };
}

export function ParticipationBadge({ state }: { state: ParticipationState }) {
  const b = state.badge;
  if (!b) return null;
  if (b.domain === 'attended') return <AttendedBadge />;
  if (b.domain === 'waitlist') return <StatusBadge domain="waitlist" status={b.status} />;
  return <StatusBadge domain="booking" status={b.status} />;
}

/**
 * One state, one next action (UI-UX plan P1.1), the same as on the web. Requests and waitlist joins
 * happen here; every other action opens the screen that already owns it (booking: cancel with its
 * confirmation, ticket, review; waitlist entry: accept or decline against the live deadline).
 */
export function ParticipationPanel({
  state,
  clubName,
  onRequest,
  onJoinWaitlist,
  joining,
}: {
  state: ParticipationState;
  clubName: string;
  onRequest: () => void;
  onJoinWaitlist: () => void;
  joining: boolean;
}) {
  const { m, f } = useI18n();
  const fmt = useFormat();
  const p = m.participation;
  const sentence =
    state.kind === 'pending'
      ? f(p.pendingNext, { club: clubName })
      : state.kind === 'approved'
        ? p.approvedNext
        : state.kind === 'attended'
          ? p.attendedNext
          : state.kind === 'waiting'
            ? f(p.waitingNext, { position: String(state.position ?? 1) })
            : state.kind === 'offered' && state.offerExpiresAt
              ? f(p.offeredNext, { time: fmt.date(state.offerExpiresAt) })
              : state.kind === 'ended' && state.badge?.domain === 'booking'
                ? p[state.badge.status as 'rejected' | 'cancelled' | 'expired']
                : null;
  const toBooking = (ticket = false) =>
    state.bookingId && router.push({ pathname: ticket ? '/booking/[bookingId]/ticket' : '/booking/[bookingId]', params: { bookingId: state.bookingId } });
  const toEntry = () => state.entryId && router.push({ pathname: '/waitlist/[entryId]', params: { entryId: state.entryId } });

  const primary = (() => {
    switch (state.primary) {
      case 'request':
        return <Button title={m.activity.request} onPress={onRequest} testID="request-booking" />;
      case 'joinWaitlist':
        return <Button variant="secondary" title={m.activity.waitlist} loading={joining} onPress={onJoinWaitlist} testID="join-waitlist" />;
      case 'viewRequest':
        return <Button title={p.viewRequest} onPress={() => toBooking()} testID="participation-primary" />;
      case 'viewTicket':
        return <Button title={p.viewTicket} onPress={() => toBooking(true)} testID="participation-primary" />;
      case 'review':
        return <Button title={p.review} onPress={() => toBooking()} testID="participation-primary" />;
      case 'viewWaitlist':
        return <Button title={p.viewWaitlist} onPress={toEntry} testID="participation-primary" />;
      case 'acceptOffer':
        return <Button title={p.acceptOffer} onPress={toEntry} testID="participation-primary" />;
      default:
        return null;
    }
  })();

  return (
    <View style={{ gap: 10 }} accessibilityLiveRegion="polite" testID={`participation-${state.kind}`}>
      {state.badge || sentence ? (
        <View style={{ gap: 6, alignItems: 'flex-start' }}>
          <ParticipationBadge state={state} />
          {sentence ? <Text size="s">{sentence}</Text> : null}
        </View>
      ) : null}
      {primary}
      {state.kind === 'approved' ? <Button variant="secondary" title={p.bookingDetails} onPress={() => toBooking()} testID="participation-secondary" /> : null}
    </View>
  );
}

export { participationAction };

'use client';

import { apiKey, participationAction, participationBatches, unwrap, type Participation, type ParticipationState } from '@hobbi/api-client';
import { useQueries } from '@tanstack/react-query';
import { HourglassIcon } from 'lucide-react';
import Link from 'next/link';
import { useFormat } from '@/components/kit';
import { AttendedBadge, StatusBadge } from '@/components/status-badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { api, useMe } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

/** Prefix for invalidating every participation read after a booking or waitlist change. */
export const participationKey = apiKey('/v1/me/participation');

/**
 * The signed-in explorer's own state on these sessions (`GET /v1/me/participation`), keyed by
 * session id. Public lists stay identical for everyone; this read adds the personal layer (P0.1).
 * Pass each independently growing list as its own group (see `participationBatches`).
 */
export function useParticipation(...groups: (readonly string[])[]): Map<string, Participation> {
  const me = useMe();
  const enabled = me.data?.accountType === 'explorer';
  // One read per batch of at most 50 ids (the API's cap), so every card on every loaded page gets its state.
  return useQueries({
    queries: participationBatches(groups).map((ids) => ({
      queryKey: apiKey('/v1/me/participation', { query: { sessionId: ids } }),
      queryFn: () => unwrap(api().GET('/v1/me/participation', { params: { query: { sessionId: ids } } })),
      enabled,
      staleTime: 0,
    })),
    combine: (results) => new Map(results.flatMap((r) => (r.data?.data ?? []).map((p) => [p.sessionId, p] as const))),
  });
}

export function ParticipationBadge({ state }: { state: ParticipationState }) {
  const b = state.badge;
  if (!b) return null;
  if (b.domain === 'attended') return <AttendedBadge />;
  if (b.domain === 'waitlist') return <StatusBadge domain="waitlist" status={b.status} />;
  return <StatusBadge domain="booking" status={b.status} />;
}

/**
 * One state, one next action (UI-UX plan P1.1). Requests and waitlist joins happen here; every other
 * action opens the screen that already owns it (booking page: cancel with its confirmation, ticket,
 * review; waitlist page: accept or decline against the live deadline).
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
  const { m, f, locale } = useI18n();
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
            ? f(p.waitingNext, { position: fmt.number(state.position ?? 1) })
            : state.kind === 'offered' && state.offerExpiresAt
              ? f(p.offeredNext, { time: fmt.date(state.offerExpiresAt) })
              : state.kind === 'ended' && state.badge?.domain === 'booking'
                ? p[state.badge.status as 'rejected' | 'cancelled' | 'expired']
                : null;
  const booking = state.bookingId ? `/${locale}/bookings/${state.bookingId}` : null;
  const entry = state.entryId ? `/${locale}/waitlist/${state.entryId}` : null;
  const link = (href: string | null, label: string, variant: 'default' | 'secondary' = 'default') =>
    href ? (
      <Link href={href} className={buttonVariants({ size: 'lg', variant, className: 'w-full' })} data-testid={`participation-${variant === 'default' ? 'primary' : 'secondary'}`}>
        {label}
      </Link>
    ) : null;

  let primary: React.ReactNode = null;
  switch (state.primary) {
    case 'request':
      primary = (
        <Button size="lg" className="w-full" onClick={onRequest} data-testid="request-booking">
          {m.activity.request}
        </Button>
      );
      break;
    case 'joinWaitlist':
      primary = (
        <Button size="lg" variant="surface" className="w-full" onClick={onJoinWaitlist} disabled={joining} data-testid="join-waitlist">
          <HourglassIcon data-icon="inline-start" aria-hidden />
          {m.activity.waitlist}
        </Button>
      );
      break;
    case 'viewRequest':
      primary = link(booking, p.viewRequest);
      break;
    case 'viewTicket':
      primary = link(booking && `${booking}/ticket`, p.viewTicket);
      break;
    case 'review':
      primary = link(booking, p.review);
      break;
    case 'viewWaitlist':
      primary = link(entry, p.viewWaitlist);
      break;
    case 'acceptOffer':
      primary = link(entry, p.acceptOffer);
      break;
  }

  return (
    <div className="flex flex-col gap-3" aria-live="polite" data-testid="participation" data-state={state.kind}>
      {state.badge || sentence ? (
        <div className="flex flex-col gap-1.5">
          <ParticipationBadge state={state} />
          {sentence ? <p className="text-sm">{sentence}</p> : null}
        </div>
      ) : null}
      {primary}
      {state.kind === 'approved' ? link(booking, p.bookingDetails, 'secondary') : null}
    </div>
  );
}

export { participationAction };

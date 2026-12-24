'use client';

import { ApiError, apiKey, unwrap, type components } from '@hobbi/api-client';
import { intlLocale } from '@hobbi/i18n';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HourglassIcon } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ConfirmButton, EmptyBlock, ListSkeleton, Page, PageHeader, useFormat } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { StatusBadge } from '@/components/status-badge';
import { AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

type Entry = components['schemas']['WaitlistEntryView'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Ticks once a second while `until` is in the future; returns the milliseconds left (never negative). */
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

function useDuration() {
  const { locale } = useI18n();
  const tag = intlLocale(locale);
  const unit = (n: number, u: 'hour' | 'minute' | 'second') => new Intl.NumberFormat(tag, { style: 'unit', unit: u, unitDisplay: 'short' }).format(n);
  return (ms: number) => {
    const total = Math.ceil(ms / 1000);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return h > 0 ? `${unit(h, 'hour')} ${unit(m, 'minute')}` : m > 0 ? `${unit(m, 'minute')} ${unit(s, 'second')}` : unit(s, 'second');
  };
}

/**
 * E10: a spot offer with a live countdown to `offerExpiresAt` (BR-WL-5). Accepting creates a booking
 * that the club still reviews (BR-WL-6), so it opens the booking. Every end state is explicit: the
 * clock running out, `status: expired` from the server, and `OFFER_EXPIRED` on accept all show the
 * same "offer ended" state. There is no single-entry endpoint, so the entry comes from
 * `waitlists.listMine`, filtered by the session when the link carries it (G-19).
 */
export default function OfferPage() {
  const { entryId } = useParams<{ entryId: string }>();
  const sessionParam = useSearchParams().get('session');
  const sessionId = sessionParam && UUID.test(sessionParam) ? sessionParam : undefined;
  const { m, f, locale, errorMessage } = useI18n();
  const fmt = useFormat();
  const duration = useDuration();
  const router = useRouter();
  const queryClient = useQueryClient();
  const query = { ...(sessionId ? { sessionId } : {}), limit: 100 };
  const entries = useQuery({
    queryKey: apiKey('/v1/me/waitlist-entries', { query }),
    queryFn: () => unwrap(api().GET('/v1/me/waitlist-entries', { params: { query } })),
  });
  const entry: Entry | undefined = entries.data?.data.find((e) => e.id === entryId);
  const remaining = useRemaining(entry?.status === 'offered' ? entry.offerExpiresAt : null);
  const [expiredByServer, setExpiredByServer] = useState(false);

  const refresh = () =>
    Promise.all([queryClient.invalidateQueries({ queryKey: apiKey('/v1/me/waitlist-entries') }), queryClient.invalidateQueries({ queryKey: apiKey('/v1/me/bookings') })]);
  const accept = useMutation({
    mutationFn: () => unwrap(api().POST('/v1/waitlist-entries/{entryId}/accept', { params: { path: { entryId } } })),
    onSuccess: async (booking) => {
      toast.success(m.offer.acceptedTitle);
      await refresh();
      router.push(`/${locale}/bookings/${booking.id}`);
    },
    onError: async (e) => {
      if (e instanceof ApiError && e.code === 'OFFER_EXPIRED') setExpiredByServer(true);
      else toast.error(errorMessage(e));
      await refresh();
    },
  });
  const decline = useMutation({
    mutationFn: () => unwrap(api().POST('/v1/waitlist-entries/{entryId}/decline', { params: { path: { entryId } } })),
    onSuccess: refresh,
    onError: (e) => toast.error(errorMessage(e)),
  });

  const back = `/${locale}/bookings?tab=waitlist`;
  if (entries.isPending)
    return (
      <Page>
        <ListSkeleton rows={2} />
      </Page>
    );
  if (entries.isError)
    return (
      <Page>
        <ErrorState error={entries.error} onRetry={() => void entries.refetch()} />
      </Page>
    );
  if (!entry)
    return (
      <Page>
        <PageHeader title={m.offer.title} backHref={back} />
        <EmptyBlock
          title={m.offer.notFound}
          action={
            <Link href={back} className={buttonVariants({ variant: 'secondary' })}>
              {m.offer.viewWaitlist}
            </Link>
          }
        />
      </Page>
    );

  const expired = entry.status === 'expired' || expiredByServer || (entry.status === 'offered' && remaining === 0);
  const activityHref = `/${locale}/activities/${entry.activity.id}`;
  const end = (title: string, body?: string, action?: React.ReactNode) => (
    <Card data-testid="offer-end">
      <CardContent className="flex flex-col items-start gap-3 pt-6">
        <h2 className="text-xl font-semibold">{title}</h2>
        {body ? <p>{body}</p> : null}
        {action}
      </CardContent>
    </Card>
  );
  const activityLink = (
    <Link href={activityHref} className={buttonVariants({ variant: 'secondary' })}>
      {m.offer.viewActivity}
    </Link>
  );

  return (
    <Page>
      <PageHeader
        title={<bdi>{entry.activity.title}</bdi>}
        lead={
          <>
            <bdi>{entry.club.name}</bdi> · {fmt.sessionTime(entry.session.startsAt, entry.session.timezone)}
          </>
        }
        backHref={back}
        actions={<StatusBadge domain="waitlist" status={expired ? 'expired' : entry.status} />}
      />
      {expired ? (
        end(m.offer.expiredTitle, m.offer.expiredBody, activityLink)
      ) : entry.status === 'offered' ? (
        <Card data-testid="offer-open">
          <CardContent className="flex flex-col gap-4 pt-6">
            <p>{m.offer.lead}</p>
            <div className="flex items-center gap-3 rounded-[var(--hb-radius-m)] bg-muted p-4">
              <HourglassIcon className="size-6 shrink-0" aria-hidden />
              <div className="flex flex-col">
                <span role="timer" className="text-xl font-bold tabular-nums" data-testid="offer-countdown">
                  {f(m.offer.timeLeft, { time: duration(remaining ?? 0) })}
                </span>
                {entry.offerExpiresAt ? <span className="text-sm">{f(m.offer.expiresAt, { time: fmt.date(entry.offerExpiresAt) })}</span> : null}
              </div>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button size="lg" onClick={() => accept.mutate()} disabled={accept.isPending} data-testid="offer-accept">
                {m.offer.accept}
              </Button>
              <ConfirmButton
                trigger={
                  <AlertDialogTrigger asChild>
                    <Button size="lg" variant="secondary" data-testid="offer-decline">
                      {m.offer.decline}
                    </Button>
                  </AlertDialogTrigger>
                }
                title={m.offer.declineTitle}
                body={m.offer.declineBody}
                confirmLabel={m.offer.decline}
                onConfirm={() => decline.mutate()}
                pending={decline.isPending}
              />
            </div>
          </CardContent>
        </Card>
      ) : entry.status === 'accepted' ? (
        end(
          m.offer.acceptedTitle,
          m.offer.acceptedBody,
          entry.bookingId ? (
            <Link href={`/${locale}/bookings/${entry.bookingId}`} className={buttonVariants()}>
              {m.offer.viewBooking}
            </Link>
          ) : null,
        )
      ) : entry.status === 'waiting' ? (
        end(
          m.offer.waitingTitle,
          entry.position ? f(m.bookings.position, { n: fmt.number(entry.position) }) : undefined,
          <Link href={back} className={buttonVariants({ variant: 'secondary' })}>
            {m.offer.viewWaitlist}
          </Link>,
        )
      ) : (
        end(entry.status === 'declined' ? m.offer.declinedTitle : entry.status === 'left' ? m.offer.leftTitle : m.offer.removedTitle, undefined, activityLink)
      )}
      {accept.error && !(accept.error instanceof ApiError && accept.error.code === 'OFFER_EXPIRED') ? (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{errorMessage(accept.error)}</AlertDescription>
        </Alert>
      ) : null}
    </Page>
  );
}

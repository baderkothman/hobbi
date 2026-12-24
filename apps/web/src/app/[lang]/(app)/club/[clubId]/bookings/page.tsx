'use client';

import { apiKey, flattenPages, unwrap, type components } from '@hobbi/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckIcon, PhoneIcon } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { ConfirmButton, EmptyBlock, ListSkeleton, LoadMore, Page, PageHeader, useFormat } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { StatusBadge } from '@/components/status-badge';
import { AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useClubBookings, useSessions } from '@/features/club/hooks';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

type Booking = components['schemas']['BookingView'];
const FILTERS = ['pending', 'approved', 'all'] as const;

/**
 * C10: oldest first. Approve and Reject sit inside each request (UX law 10); no optimistic update,
 * because only the API decides. A pending request already holds its seat (BR-BKG-2). Phone numbers
 * appear only when the API returns them, on approved bookings (BR-BKG-9).
 */
export default function BookingRequestsPage() {
  const { clubId } = useParams<{ clubId: string }>();
  const { m, f, locale, errorMessage } = useI18n();
  const fmt = useFormat();
  const router = useRouter();
  const search = useSearchParams();
  const requested = search.get('status');
  const sessionParam = search.get('session');
  const sessionId = sessionParam && /^[0-9a-f-]{36}$/i.test(sessionParam) ? sessionParam : undefined;
  const filter = FILTERS.find((x) => x === requested) ?? 'pending';
  const bookings = useClubBookings(clubId, { ...(filter === 'all' ? {} : { status: filter }), ...(sessionId ? { sessionId } : {}) });
  const queryClient = useQueryClient();
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/bookings') }),
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/activities/{activityId}/sessions') }),
    ]);

  const approve = useMutation({
    mutationFn: (b: Booking) => unwrap(api().POST('/v1/bookings/{bookingId}/approve', { params: { path: { bookingId: b.id } } })),
    onSuccess: async (_, b) => {
      toast.success(f(m.requests.approved, { name: b.explorer?.displayName ?? '' }));
      await refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const reject = useMutation({
    mutationFn: ({ b, reason }: { b: Booking; reason: string }) =>
      unwrap(api().POST('/v1/bookings/{bookingId}/reject', { params: { path: { bookingId: b.id } }, body: reason ? { reason } : {} })),
    onSuccess: async (_, { b }) => {
      toast.success(f(m.requests.rejected, { name: b.explorer?.displayName ?? '' }));
      await refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const cancel = useMutation({
    mutationFn: ({ b, reason }: { b: Booking; reason: string }) => unwrap(api().POST('/v1/bookings/{bookingId}/cancel', { params: { path: { bookingId: b.id } }, body: { reason } })),
    onSuccess: async (_, { b }) => {
      toast.success(f(m.requests.cancelled, { name: b.explorer?.displayName ?? '' }));
      await refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const list = flattenPages(bookings.data?.pages);
  const base = `/${locale}/club/${clubId}/bookings`;
  const withSession = (q: string) => `${base}?${q}${sessionId ? `&session=${sessionId}` : ''}`;
  // Seats for the filtered session (BR-BKG-2: pending requests already hold theirs).
  const activityId = list[0]?.activity.id;
  const sessions = useSessions(activityId ?? '', {});
  const session = sessionId ? flattenPages(sessions.data?.pages).find((s) => s.id === sessionId) : undefined;

  return (
    <Page wide>
      <PageHeader title={m.requests.title} lead={m.requests.lead} />
      {sessionId ? (
        <div className="flex flex-wrap items-center gap-3 rounded-[var(--hb-radius-m)] bg-muted p-3 text-sm" data-testid="session-filter">
          <span className="font-semibold">{m.requests.forSession}</span>
          {session ? (
            <span>
              {fmt.sessionTime(session.startsAt, session.timezone)}
              {session.capacity != null
                ? ` · ${f(m.requests.seats, { held: fmt.number(session.capacity - (session.availableSeats ?? 0)), capacity: fmt.number(session.capacity), free: fmt.number(session.availableSeats ?? 0) })}`
                : ''}
            </span>
          ) : null}
          <Link href={`${base}?status=${filter}`} className="ms-auto font-semibold text-accent-text underline-offset-4 hover:underline">
            {m.requests.allSessions}
          </Link>
        </div>
      ) : null}
      <Tabs value={filter} onValueChange={(v) => router.replace(withSession(`status=${v}`))}>
        <TabsList>
          {FILTERS.map((x) => (
            <TabsTrigger key={x} value={x} className="min-h-10 px-4">
              {m.requests.filter[x]}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {bookings.isPending ? (
        <ListSkeleton />
      ) : bookings.isError ? (
        <ErrorState error={bookings.error} onRetry={() => void bookings.refetch()} />
      ) : list.length === 0 ? (
        <EmptyBlock title={m.requests.empty} body={m.requests.emptyBody} />
      ) : (
        <ul className="flex flex-col gap-3">
          {list.map((b) => (
            <li key={b.id} className="flex flex-col gap-3 rounded-[var(--hb-radius-l)] border border-border bg-card p-4" data-testid="booking-request">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <bdi className="font-semibold">{b.explorer?.displayName}</bdi>
                  <bdi className="text-sm">{b.activity.title}</bdi>
                  <span className="text-sm text-muted-foreground">{fmt.sessionTime(b.session.startsAt, b.session.timezone)}</span>
                  <span className="text-xs text-muted-foreground">{f(m.requests.requestedAt, { time: fmt.date(b.createdAt) })}</span>
                </div>
                <StatusBadge domain="booking" status={b.status} />
              </div>
              {b.note ? (
                <p className="rounded-[var(--hb-radius-m)] bg-muted px-3 py-2 text-sm" dir="auto">
                  <span className="font-semibold">{m.requests.note}: </span>
                  {b.note}
                </p>
              ) : null}
              <p className="flex items-center gap-2 text-sm">
                <PhoneIcon className="size-4 text-muted-foreground" aria-hidden />
                <span className="text-muted-foreground">{m.requests.phone}:</span>
                {b.explorer?.phone ? (
                  <span dir="ltr" className="tabular-nums">
                    {b.explorer.phone}
                  </span>
                ) : (
                  <span className="text-muted-foreground">{m.requests.phoneHidden}</span>
                )}
              </p>
              {b.status === 'pending' ? (
                <div className="flex flex-wrap gap-3">
                  <Button onClick={() => approve.mutate(b)} disabled={approve.isPending && approve.variables?.id === b.id} data-testid="booking-approve">
                    <CheckIcon data-icon="inline-start" aria-hidden />
                    {m.requests.approve}
                  </Button>
                  <ConfirmButton
                    trigger={
                      <AlertDialogTrigger asChild>
                        <Button variant="secondary">{m.requests.reject}</Button>
                      </AlertDialogTrigger>
                    }
                    title={m.requests.rejectTitle}
                    body={m.requests.rejectBody}
                    confirmLabel={m.requests.reject}
                    reasonLabel={m.requests.reason}
                    onConfirm={(reason) => reject.mutate({ b, reason })}
                  />
                </div>
              ) : null}
              <div className="flex flex-wrap items-center gap-3">
                <Link href={`/${locale}/club/${clubId}/sessions/${b.session.id}`} className="inline-flex min-h-11 items-center font-semibold text-accent-text underline-offset-4 hover:underline">
                  {m.schedule.roster}
                </Link>
                {b.status === 'approved' ? (
                  <ConfirmButton
                    trigger={
                      <AlertDialogTrigger asChild>
                        <Button variant="ghost" className="text-destructive" data-testid="booking-cancel">
                          {m.requests.cancel}
                        </Button>
                      </AlertDialogTrigger>
                    }
                    title={m.requests.cancelTitle}
                    body={m.requests.cancelBody}
                    confirmLabel={m.requests.cancel}
                    reasonLabel={m.requests.cancelReason}
                    reasonRequired
                    onConfirm={(reason) => cancel.mutate({ b, reason })}
                  />
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      <LoadMore query={bookings} />
    </Page>
  );
}

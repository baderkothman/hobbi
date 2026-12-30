'use client';

import { flattenPages, unwrap, type components } from '@hobbi/api-client';
import { useMutation } from '@tanstack/react-query';
import { CheckIcon, PhoneIcon } from 'lucide-react';
import Link from 'next/link';
import { cn } from 'cn';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmButton, EmptyBlock, ListSkeleton, LoadMore, Page, PageHeader, useFormat } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { StatusBadge } from '@/components/status-badge';
import { AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Button, buttonVariants } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { useClubBookings, useSessions } from '@/features/club/hooks';
import { useBookingDecisions } from '@/features/club/use-booking-decisions';
import { PersonAvatar } from '@/features/social/person-row';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

type Booking = components['schemas']['BookingView'];
const FILTERS = ['pending', 'approved', 'rejected', 'all'] as const;
/** Stitch C10: one grid template for the header and every row, so the list reads as a table on wide screens. */
const COLS = 'lg:grid lg:grid-cols-[1.25rem_minmax(0,1.3fr)_minmax(0,1.5fr)_5.5rem_minmax(0,1.2fr)_6.5rem_13.5rem] lg:items-center lg:gap-4';

/**
 * C10: oldest first. Approve and Reject sit inside each request (UX law 10); several pending requests
 * can be selected and decided together (UI-UX plan P3.3). No optimistic update, because only the API
 * decides; a batch runs one request at a time and reports what failed. Batch approval can't overfill
 * a session: pending requests already hold their seats. A pending request already holds its seat (BR-BKG-2). Phone numbers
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
  const { approve, reject, refresh } = useBookingDecisions();

  const cancel = useMutation({
    mutationFn: ({ b, reason }: { b: Booking; reason: string }) => unwrap(api().POST('/v1/bookings/{bookingId}/cancel', { params: { path: { bookingId: b.id } }, body: { reason } })),
    onSuccess: async (_, { b }) => {
      toast.success(f(m.requests.cancelled, { name: b.explorer?.displayName ?? '' }));
      await refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const batch = useMutation({
    mutationFn: async ({ action, ids, reason }: { action: 'approve' | 'reject'; ids: string[]; reason?: string }) => {
      const failed: unknown[] = [];
      let ok = 0;
      for (const bookingId of ids) {
        try {
          if (action === 'approve') await unwrap(api().POST('/v1/bookings/{bookingId}/approve', { params: { path: { bookingId } } }));
          else await unwrap(api().POST('/v1/bookings/{bookingId}/reject', { params: { path: { bookingId } }, body: reason ? { reason } : {} }));
          ok += 1;
        } catch (e) {
          failed.push(e);
        }
      }
      return { action, ok, failed };
    },
    onSuccess: async ({ action, ok, failed }) => {
      if (ok) toast.success(f(action === 'approve' ? m.requests.batchApproved : m.requests.batchRejected, { n: fmt.number(ok) }));
      if (failed.length) toast.error(f(m.requests.batchFailed, { n: fmt.number(failed.length), reason: errorMessage(failed[0]) }));
      setSelected(new Set());
      await refresh();
    },
  });

  const list = flattenPages(bookings.data?.pages);
  const pendingShown = list.filter((b) => b.status === 'pending');
  const chosen = pendingShown.filter((b) => selected.has(b.id));
  const toggle = (id: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const base = `/${locale}/club/${clubId}/bookings`;
  const withSession = (q: string) => `${base}?${q}${sessionId ? `&session=${sessionId}` : ''}`;
  // Seats for the filtered session (BR-BKG-2: pending requests already hold theirs).
  const activityId = list[0]?.activity.id;
  const sessions = useSessions(activityId ?? '', {});
  const session = sessionId ? flattenPages(sessions.data?.pages).find((s) => s.id === sessionId) : undefined;

  return (
    <Page wide>
      <PageHeader title={m.requests.title} />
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
          <Link href={`${base}?status=${filter}`} className="ms-auto font-semibold text-accent-strong underline-offset-4 hover:underline">
            {m.requests.allSessions}
          </Link>
        </div>
      ) : null}
      {/* Filter chips (FD-16); the choice lives in the URL, so back and forward restore it. */}
      <div className="flex flex-wrap gap-2" role="group" aria-label={m.requests.title}>
        {FILTERS.map((x) => (
          <button
            key={x}
            type="button"
            aria-pressed={filter === x}
            onClick={() => router.replace(withSession(`status=${x}`))}
            className={cn(
              'inline-flex min-h-10 items-center rounded-full border px-4 text-sm font-medium transition-colors',
              filter === x ? 'border-foreground bg-foreground text-background' : 'border-line-strong bg-card hover:bg-muted',
            )}
          >
            {m.requests.filter[x]}
          </button>
        ))}
      </div>
      {bookings.isPending ? (
        <ListSkeleton />
      ) : bookings.isError ? (
        <ErrorState error={bookings.error} onRetry={() => void bookings.refetch()} />
      ) : list.length === 0 ? (
        <EmptyBlock title={m.requests.empty} body={m.requests.emptyBody} />
      ) : (
        <>
        {pendingShown.length > 1 ? (
          <div className="surface sticky top-16 z-[var(--hb-z-sticky)] flex flex-wrap items-center gap-3 rounded-[var(--hb-radius-l)] p-3" data-testid="batch-bar">
            <label className="flex min-h-10 items-center gap-2 text-sm font-medium">
              <Checkbox
                checked={chosen.length === pendingShown.length ? true : chosen.length ? 'indeterminate' : false}
                onCheckedChange={(v) => setSelected(v === true ? new Set(pendingShown.map((b) => b.id)) : new Set())}
                data-testid="batch-select-all"
              />
              {m.requests.selectAll}
            </label>
            <span className="text-sm text-muted-foreground" aria-live="polite">
              {f(m.requests.selected, { n: fmt.number(chosen.length) })}
            </span>
            <div className="ms-auto flex flex-wrap gap-2">
              <Button onClick={() => batch.mutate({ action: 'approve', ids: chosen.map((b) => b.id) })} disabled={!chosen.length || batch.isPending} data-testid="batch-approve">
                <CheckIcon data-icon="inline-start" aria-hidden />
                {m.requests.approveSelected}
              </Button>
              <ConfirmButton
                trigger={
                  <AlertDialogTrigger asChild>
                    <Button variant="secondary" disabled={!chosen.length || batch.isPending} data-testid="batch-reject">
                      {m.requests.rejectSelected}
                    </Button>
                  </AlertDialogTrigger>
                }
                title={m.requests.rejectSelected}
                body={m.requests.rejectSelectedBody}
                confirmLabel={m.requests.reject}
                reasonLabel={m.requests.reason}
                onConfirm={(reason) => batch.mutate({ action: 'reject', ids: chosen.map((b) => b.id), reason })}
              />
            </div>
          </div>
        ) : null}
        <div className="overflow-hidden rounded-[var(--hb-radius-l)] border border-border bg-card">
          <div className={`hidden border-b border-border bg-muted/50 px-4 py-2.5 text-xs font-semibold text-muted-foreground ${COLS}`} aria-hidden>
            <span />
            <span>{m.requests.columns.person}</span>
            <span>{m.requests.columns.session}</span>
            <span>{m.requests.columns.requested}</span>
            <span>{m.requests.columns.note}</span>
            <span>{m.requests.columns.status}</span>
            <span className="text-end">{m.requests.columns.actions}</span>
          </div>
          <ul className="divide-y divide-border">
            {list.map((b) => {
              const selectable = b.status === 'pending' && pendingShown.length > 1;
              return (
                <li key={b.id} className={`relative flex flex-col gap-3 p-4 lg:py-3 ${COLS} ${selectable ? 'max-lg:ps-12' : ''} ${selected.has(b.id) ? 'bg-primary/5' : ''}`} data-testid="booking-request">
                  <div className="max-lg:absolute max-lg:start-4 max-lg:top-6">
                    {selectable ? (
                      <Checkbox
                        checked={selected.has(b.id)}
                        onCheckedChange={(v) => toggle(b.id, v === true)}
                        aria-label={f(m.requests.select, { name: b.explorer?.displayName ?? '' })}
                        data-testid="booking-select"
                      />
                    ) : null}
                  </div>
                  <div className="flex min-w-0 items-center gap-3 max-lg:pe-24">
                    <PersonAvatar person={{ displayName: b.explorer?.displayName ?? '?' }} className="size-9 lg:size-8" />
                    <div className="flex min-w-0 flex-col">
                      <bdi className="truncate font-semibold lg:text-sm">{b.explorer?.displayName}</bdi>
                      {b.explorer?.phone ? (
                        <span className="flex items-center gap-1 text-xs text-muted-foreground">
                          <PhoneIcon className="size-3" aria-hidden />
                          <span className="sr-only">{m.requests.phone}: </span>
                          <span dir="ltr" className="tabular-nums">
                            {b.explorer.phone}
                          </span>
                        </span>
                      ) : b.status === 'pending' ? (
                        <span className="text-xs text-muted-foreground lg:hidden">
                          {m.requests.phone}: {m.requests.phoneHidden}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex min-w-0 flex-col">
                    <bdi className="truncate text-sm font-medium">{b.activity.title}</bdi>
                    <span className="text-sm text-muted-foreground">{fmt.sessionRange(b.session.startsAt, b.session.endsAt, b.session.timezone)}</span>
                  </div>
                  <span className="text-xs text-muted-foreground lg:text-sm">
                    <span className="lg:hidden">{f(m.requests.requestedAt, { time: fmt.date(b.createdAt) })}</span>
                    <span className="whitespace-nowrap max-lg:hidden">{fmt.date(b.createdAt, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                  </span>
                  {b.note ? (
                    <p className="text-sm max-lg:rounded-[var(--hb-radius-m)] max-lg:bg-muted max-lg:px-3 max-lg:py-2 lg:truncate lg:text-muted-foreground" dir="auto" title={b.note}>
                      <span className="font-semibold lg:sr-only">{m.requests.note}: </span>
                      {b.note}
                    </p>
                  ) : (
                    <span className="text-muted-foreground max-lg:hidden" aria-hidden>
                      –
                    </span>
                  )}
                  <span className="max-lg:absolute max-lg:end-4 max-lg:top-4">
                    <StatusBadge domain="booking" status={b.status} />
                  </span>
                  <div className="flex flex-wrap items-center gap-2 lg:justify-end">
                    {b.status === 'pending' ? (
                      <>
                        <Button size="sm" onClick={() => approve.mutate(b)} disabled={approve.isPending && approve.variables?.id === b.id} data-testid="booking-approve">
                          <CheckIcon data-icon="inline-start" aria-hidden />
                          {m.requests.approve}
                        </Button>
                        <ConfirmButton
                          trigger={
                            <AlertDialogTrigger asChild>
                              <Button size="sm" variant="outline">
                                {m.requests.reject}
                              </Button>
                            </AlertDialogTrigger>
                          }
                          title={m.requests.rejectTitle}
                          body={m.requests.rejectBody}
                          confirmLabel={m.requests.reject}
                          reasonLabel={m.requests.reason}
                          onConfirm={(reason) => reject.mutate({ b, reason })}
                        />
                      </>
                    ) : (
                      <Link href={`/${locale}/club/${clubId}/sessions/${b.session.id}`} className={buttonVariants({ size: 'sm', variant: 'ghost' })}>
                        {m.schedule.roster}
                      </Link>
                    )}
                    {b.status === 'approved' ? (
                      <ConfirmButton
                        trigger={
                          <AlertDialogTrigger asChild>
                            <Button size="sm" variant="ghost" className="text-destructive" data-testid="booking-cancel">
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
              );
            })}
          </ul>
        </div>
        </>
      )}
      <LoadMore query={bookings} />
    </Page>
  );
}

'use client';

import { ApiError, apiKey, flattenPages, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarPlusIcon, MapPinIcon, StarIcon, TicketIcon } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { cn } from 'cn';
import { ConfirmButton, Page, PageHeader, QueryView, useFormat } from '@/components/kit';
import { StatusBadge } from '@/components/status-badge';
import { AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldLabel } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';
import { SessionAnnouncements } from '@/features/session-announcements';

/**
 * E08: what happens next, the ticket once approved, and a review after the session ends. The API
 * decides review eligibility (BR-REV-1); this page only hides the form where it plainly cannot apply.
 */
export default function BookingPage() {
  const { bookingId } = useParams<{ bookingId: string }>();
  const { m, f, locale, errorMessage } = useI18n();
  const fmt = useFormat();
  const queryClient = useQueryClient();
  const [now] = useState(() => Date.now());
  const params = { path: { bookingId } };
  const booking = useQuery({
    queryKey: apiKey('/v1/bookings/{bookingId}', params),
    queryFn: () => unwrap(api().GET('/v1/bookings/{bookingId}', { params })),
  });
  const cancel = useMutation({
    mutationFn: () => unwrap(api().POST('/v1/bookings/{bookingId}/cancel', { params, body: {} })),
    onSuccess: async () => {
      toast.success(m.booking.cancelled);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: apiKey('/v1/bookings/{bookingId}') }),
        queryClient.invalidateQueries({ queryKey: apiKey('/v1/me/bookings') }),
      ]);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const calendar = useMutation({
    mutationFn: async () => {
      const res = await api().GET('/v1/bookings/{bookingId}/calendar.ics', { params, parseAs: 'blob' });
      const blob = await unwrap(Promise.resolve(res));
      const url = URL.createObjectURL(new Blob([blob as Blob], { type: 'text/calendar' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'hobbi-booking.ics';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <Page>
      <QueryView query={booking}>
        {(b) => {
          const ended = new Date(b.session.endsAt).getTime() < now;
          const live = b.status === 'pending' || b.status === 'approved';
          return (
            <>
              <PageHeader title={<bdi>{b.activity.title}</bdi>} lead={<bdi>{b.club.name}</bdi>} backHref={`/${locale}/bookings`} actions={<StatusBadge domain="booking" status={b.status} />} />
              <Card>
                <CardContent className="flex flex-col gap-3 pt-6">
                  <p className="text-lg font-semibold">{fmt.sessionTime(b.session.startsAt, b.session.timezone)}</p>
                  {b.session.location ? (
                    <p className="flex items-center gap-2 text-sm">
                      <MapPinIcon className="size-4 text-muted-foreground" aria-hidden />
                      <bdi>
                        {b.session.location.name}, {b.session.location.city}
                      </bdi>
                    </p>
                  ) : null}
                  {b.status === 'pending' ? (
                    <Alert>
                      <AlertDescription>{f(m.activity.nextBody, { club: b.club.name })}</AlertDescription>
                    </Alert>
                  ) : null}
                  {b.reason ? (
                    <div className="rounded-[var(--hb-radius-m)] bg-muted p-3 text-sm">
                      <p className="font-semibold">{m.booking.clubReason}</p>
                      <p dir="auto">{b.reason}</p>
                    </div>
                  ) : null}
                </CardContent>
              </Card>

              {b.status === 'approved' && !ended ? (
                <div className="flex flex-col gap-2 sm:flex-row">
                  {b.ticketAvailable ? (
                    <Link href={`/${locale}/bookings/${b.id}/ticket`} className={buttonVariants({ size: 'lg' })} data-testid="show-ticket">
                      <TicketIcon data-icon="inline-start" aria-hidden />
                      {m.booking.ticket}
                    </Link>
                  ) : null}
                  <Button size="lg" variant="secondary" onClick={() => calendar.mutate()} disabled={calendar.isPending}>
                    <CalendarPlusIcon data-icon="inline-start" aria-hidden />
                    {m.booking.calendar}
                  </Button>
                </div>
              ) : null}

              <SessionAnnouncements sessionId={b.session.id} />
              <section aria-labelledby="timeline" className="flex flex-col gap-2">
                <h2 id="timeline" className="text-lg font-semibold">
                  {m.booking.timeline}
                </h2>
                <ol className="flex flex-col gap-1 border-s-2 border-border ps-4 text-sm">
                  <li>{f(m.booking.requested, { time: fmt.date(b.createdAt) })}</li>
                  {b.decidedAt ? <li>{f(m.booking.decided, { time: fmt.date(b.decidedAt) })}</li> : null}
                  {b.cancelledAt ? <li>{f(m.booking.cancelledAt, { time: fmt.date(b.cancelledAt) })}</li> : null}
                </ol>
              </section>

              {b.status === 'approved' && ended ? <ReviewCard bookingId={b.id} activityId={b.activity.id} startsAt={b.session.startsAt} /> : null}

              {live && !ended ? (
                <ConfirmButton
                  trigger={
                    <AlertDialogTrigger asChild>
                      <Button variant="ghost" className="self-start text-destructive">
                        {m.booking.cancel}
                      </Button>
                    </AlertDialogTrigger>
                  }
                  title={m.booking.cancelTitle}
                  body={m.booking.cancelBody}
                  confirmLabel={m.booking.cancel}
                  onConfirm={() => cancel.mutate()}
                  pending={cancel.isPending}
                />
              ) : null}
            </>
          );
        }}
      </QueryView>
    </Page>
  );
}

/** One review per booking, final once posted (Q-14). Already-posted reviews are found in /me/reviews. */
function ReviewCard({ bookingId, activityId, startsAt }: { bookingId: string; activityId: string; startsAt: string }) {
  const { m, f, errorMessage } = useI18n();
  const queryClient = useQueryClient();
  const [rating, setRating] = useState(0);
  const [body, setBody] = useState('');
  const mine = useInfiniteQuery({
    queryKey: apiKey('/v1/me/reviews'),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/me/reviews', { params: { query: { cursor: pageParam, limit: 100 } } })),
    getNextPageParam: () => undefined,
  });
  const existing = flattenPages(mine.data?.pages).find((r) => r.activity?.id === activityId && new Date(r.sessionStartsAt).getTime() === new Date(startsAt).getTime());
  const post = useMutation({
    mutationFn: () =>
      unwrap(api().POST('/v1/bookings/{bookingId}/review', { params: { path: { bookingId } }, body: body.trim() ? { rating, body: body.trim() } : { rating } })),
    onSuccess: async () => {
      toast.success(m.booking.reviewed);
      await queryClient.invalidateQueries({ queryKey: apiKey('/v1/me/reviews') });
    },
    onError: async (e) => {
      if (e instanceof ApiError && e.code === 'REVIEW_EXISTS') await queryClient.invalidateQueries({ queryKey: apiKey('/v1/me/reviews') });
    },
  });
  if (mine.isPending) return null;
  if (existing)
    return (
      <Card>
        <CardHeader>
          <CardTitle>{m.booking.review}</CardTitle>
          <CardDescription>{f(m.booking.stars, { n: String(existing.rating) })}</CardDescription>
        </CardHeader>
        {existing.body ? (
          <CardContent>
            <p dir="auto">{existing.body}</p>
          </CardContent>
        ) : null}
      </Card>
    );
  if (post.error instanceof ApiError && post.error.code === 'REVIEW_NOT_ALLOWED')
    return (
      <Alert>
        <AlertDescription>{errorMessage(post.error)}</AlertDescription>
      </Alert>
    );
  return (
    <Card data-testid="review-form">
      <CardHeader>
        <CardTitle>{m.booking.review}</CardTitle>
        <CardDescription>{m.booking.reviewLead}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-medium">{m.booking.rating}</legend>
          <div className="flex gap-1" role="radiogroup" aria-label={m.booking.rating}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={rating === n}
                aria-label={f(m.booking.stars, { n: String(n) })}
                onClick={() => setRating(n)}
                className="grid size-11 place-items-center rounded-full hover:bg-muted"
                data-testid={`star-${n}`}
              >
                <StarIcon className={cn('size-7', n <= rating ? 'fill-primary text-primary' : 'text-muted-foreground')} aria-hidden />
              </button>
            ))}
          </div>
        </fieldset>
        <Field>
          <FieldLabel htmlFor="review-body">{m.booking.reviewBody}</FieldLabel>
          <Textarea id="review-body" value={body} maxLength={2000} onChange={(e) => setBody(e.target.value)} />
        </Field>
        {post.error ? (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{errorMessage(post.error)}</AlertDescription>
          </Alert>
        ) : null}
        <Button className="self-start" onClick={() => post.mutate()} disabled={rating === 0 || post.isPending} data-testid="post-review">
          {m.booking.submitReview}
        </Button>
      </CardContent>
    </Card>
  );
}

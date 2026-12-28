'use client';

import { ApiError, apiKey, flattenPages, idempotencyKey, unwrap, type components } from '@hobbi/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CalendarIcon, ClockIcon, MapPinIcon, WalletIcon } from 'lucide-react';
import Link from 'next/link';
import { useParams, usePathname } from 'next/navigation';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { cn } from 'cn';
import { CategoryArt, CategoryChip, EmptyBlock, ListSkeleton, Page, useFormat, VerifiedMark } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { StatusBadge } from '@/components/status-badge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { useActivity, useSessions } from '@/features/club/hooks';
import { ParticipationBadge, ParticipationPanel, participationAction, participationKey, useParticipation } from '@/features/participation';
import { ClubReviews } from '@/features/reviews/club-reviews';
import { ReportButton } from '@/features/safety/report-dialog';
import { api, useMe } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

type Session = components['schemas']['ActivitySessionView'];

/**
 * E03 + E04 (also the public P02 view), with the club's latest reviews. At most a few facts above the fold (UX law 4); club approval
 * is explained once, at the moment of requesting (UX law 5). No optimistic booking: the pending state
 * appears only after the API answers. The action comes from the explorer’s own server state
 * (`participationAction`): request, waitlist, view request or ticket, accept an offer, or review.
 */
export function ActivityView() {
  const { activityId } = useParams<{ activityId: string }>();
  const { m, f, locale, dir, errorMessage } = useI18n();
  const fmt = useFormat();
  const pathname = usePathname();
  const me = useMe();
  const queryClient = useQueryClient();
  const activity = useActivity(activityId);
  const [now] = useState(() => new Date().toISOString());
  const sessions = useSessions(activityId, { from: now });
  const [selected, setSelected] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [sent, setSent] = useState<components['schemas']['BookingView'] | null>(null);
  const key = useRef<string>(idempotencyKey());

  const list = flattenPages(sessions.data?.pages).filter((s) => s.status === 'scheduled');
  const session: Session | undefined = list.find((s) => s.id === selected) ?? list[0];
  const signedOut = me.isError || (!me.isPending && !me.data);
  const isExplorer = me.data?.accountType === 'explorer';
  const mine = useParticipation(list.map((s) => s.id));
  const stateOf = (s: Session) => participationAction({ availableSeats: s.availableSeats ?? 0 }, mine.get(s.id));

  const book = useMutation({
    mutationFn: () =>
      unwrap(
        api().POST('/v1/sessions/{sessionId}/bookings', {
          params: { path: { sessionId: session!.id } },
          body: note.trim() ? { note: note.trim() } : {},
          headers: { 'Idempotency-Key': key.current },
        }),
      ),
    onSuccess: async (booking) => {
      setSent(booking);
      key.current = idempotencyKey();
      await queryClient.invalidateQueries({ queryKey: apiKey('/v1/activities/{activityId}/sessions') });
      await queryClient.invalidateQueries({ queryKey: apiKey('/v1/me/bookings') });
      await queryClient.invalidateQueries({ queryKey: participationKey });
    },
    onError: async (e) => {
      if (e instanceof ApiError && e.code === 'SESSION_FULL') await queryClient.invalidateQueries({ queryKey: apiKey('/v1/activities/{activityId}/sessions') });
    },
  });
  const waitlist = useMutation({
    mutationFn: () => unwrap(api().POST('/v1/sessions/{sessionId}/waitlist-entries', { params: { path: { sessionId: session!.id } } })),
    onSuccess: async () => {
      toast.success(m.activity.joinedWaitlist);
      await queryClient.invalidateQueries({ queryKey: participationKey });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (activity.isPending) return <Page>{<ListSkeleton rows={3} />}</Page>;
  if (activity.isError) {
    return (
      <Page>
        {activity.error instanceof ApiError && activity.error.failure.kind === 'not_found' ? <EmptyBlock title={m.activity.unavailable} /> : <ErrorState error={activity.error} onRetry={() => void activity.refetch()} />}
      </Page>
    );
  }
  const a = activity.data;

  const action = () => {
    if (signedOut)
      return (
        <Link href={`/${locale}/sign-in?next=${encodeURIComponent(pathname)}`} className={buttonVariants({ size: 'lg', className: 'w-full' })}>
          {m.activity.signInToBook}
        </Link>
      );
    if (me.data && !isExplorer) return <p className="text-sm text-muted-foreground">{m.activity.clubsCantBook}</p>;
    if (!session) return null;
    return (
      <ParticipationPanel
        state={stateOf(session)}
        clubName={a.club.name}
        onRequest={() => (setSent(null), book.reset(), setOpen(true))}
        onJoinWaitlist={() => waitlist.mutate()}
        joining={waitlist.isPending}
      />
    );
  };

  return (
    <Page wide>
      <div className="relative h-56 overflow-hidden rounded-[var(--hb-radius-xl)] md:h-72">
        {a.cover?.url && a.cover.status === 'approved' ? (
          // eslint-disable-next-line @next/next/no-img-element -- signed, expiring URLs
          <img src={a.cover.url} alt="" fetchPriority="high" className="size-full object-cover" />
        ) : (
          <CategoryArt slug={a.category.slug} seed={a.title.length} />
        )}
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="flex flex-col gap-5">
          <div className="glass glass-regular -mt-16 flex flex-col gap-2 rounded-[var(--hb-radius-l)] p-4 md:mx-4">
            <CategoryChip category={a.category} className="self-start" />
            <h1 className="text-2xl font-semibold md:text-3xl">
              <bdi>{a.title}</bdi>
            </h1>
            <div className="flex items-center gap-2 text-sm">
              <Link href={`/${locale}/clubs/${a.club.id}`} className="font-semibold underline-offset-4 hover:underline" data-testid="activity-club">
                <bdi>{a.club.name}</bdi>
              </Link>
              {a.club.verified ? <VerifiedMark explain /> : null}
            </div>
          </div>
          <dl className="grid gap-3 sm:grid-cols-3">
            {session ? (
              <div className="rounded-[var(--hb-radius-m)] border border-border bg-card p-3">
                <dt className="flex items-center gap-1 text-xs text-muted-foreground">
                  <ClockIcon className="size-3.5" aria-hidden />
                  {m.activity.when}
                </dt>
                <dd className="font-semibold">{fmt.sessionTime(session.startsAt, session.timezone)}</dd>
                <dd className="text-xs text-muted-foreground">{f(m.ui.localTime, { tz: session.timezone })}</dd>
              </div>
            ) : null}
            {a.location ? (
              <div className="rounded-[var(--hb-radius-m)] border border-border bg-card p-3">
                <dt className="flex items-center gap-1 text-xs text-muted-foreground">
                  <MapPinIcon className="size-3.5" aria-hidden />
                  {m.activity.where}
                </dt>
                <dd className="font-semibold">
                  <bdi>{a.location.name}</bdi>
                </dd>
                <dd className="text-xs text-muted-foreground">
                  <bdi>{a.location.city}</bdi>
                </dd>
              </div>
            ) : null}
            <div className="rounded-[var(--hb-radius-m)] border border-border bg-card p-3">
              <dt className="flex items-center gap-1 text-xs text-muted-foreground">
                <WalletIcon className="size-3.5" aria-hidden />
                {m.activity.price}
              </dt>
              <dd className="font-semibold">{fmt.money(a.price)}</dd>
              <dd className="text-xs text-muted-foreground">{m.activity.payNote}</dd>
            </div>
          </dl>
          <section className="flex flex-col gap-2" aria-labelledby="sessions">
            <h2 id="sessions" className="text-lg font-semibold">
              {m.activity.sessions}
            </h2>
            {sessions.isPending ? (
              <ListSkeleton rows={2} />
            ) : list.length === 0 ? (
              <p className="text-muted-foreground">{m.activity.noSessions}</p>
            ) : (
              <div className="flex flex-col gap-2" role="radiogroup" aria-labelledby="sessions">
                {list.map((s) => {
                  const on = s.id === session?.id;
                  const left = s.availableSeats ?? 0;
                  const st = stateOf(s);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => setSelected(s.id)}
                      data-testid="session-option"
                      className={cn('flex min-h-14 items-center justify-between gap-3 rounded-[var(--hb-radius-m)] border bg-card px-4 text-start', on ? 'border-primary ring-1 ring-primary' : 'border-border')}
                    >
                      <span className="flex items-center gap-2 font-medium">
                        <CalendarIcon className="size-4 text-muted-foreground" aria-hidden />
                        {fmt.sessionTime(s.startsAt, s.timezone)}
                      </span>
                      <span className="flex items-center gap-2">
                        {st.badge ? <ParticipationBadge state={st} /> : null}
                        <span className={cn('text-sm font-semibold', left <= 3 && 'text-coral-ink')}>{fmt.seats(left)}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
          {a.description ? (
            <section className="flex flex-col gap-2">
              <h2 className="text-lg font-semibold">{m.activity.about}</h2>
              <p className="max-w-[65ch] whitespace-pre-line" dir="auto">
                {a.description}
              </p>
            </section>
          ) : null}
          <ClubReviews clubId={a.club.id} limit={3} title={m.publicReviews.title} />
          {isExplorer ? (
            <div>
              <ReportButton targetType="activity" targetId={a.id} size="sm" testId="activity-report" />
            </div>
          ) : null}
        </div>
        <aside className="glass glass-regular flex h-fit flex-col gap-3 rounded-[var(--hb-radius-l)] p-4 max-lg:fixed max-lg:inset-x-3 max-lg:bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+var(--hb-bottom-bar,0px))] max-lg:z-[var(--hb-z-nav)] lg:sticky lg:top-20">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xl font-bold">{fmt.money(a.price)}</span>
            {session ? <span className={cn('text-sm font-semibold', (session.availableSeats ?? 0) <= 3 && 'text-coral-ink')}>{fmt.seats(session.availableSeats)}</span> : null}
          </div>
          {action()}
        </aside>
      </div>
      <div className="h-24 lg:hidden" aria-hidden />

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side={dir === 'rtl' ? 'left' : 'right'} className="glass glass-thick flex w-full flex-col gap-4 p-6 sm:max-w-md">
          {sent ? (
            <div className="flex flex-col items-center gap-3 py-6 text-center" data-testid="booking-sent">
              <SheetHeader className="items-center">
                <SheetTitle className="text-2xl">{m.activity.sentTitle}</SheetTitle>
                <SheetDescription>{f(m.activity.sentBody, { club: a.club.name })}</SheetDescription>
              </SheetHeader>
              <StatusBadge domain="booking" status={sent.status} />
              <Link href={`/${locale}/bookings/${sent.id}`} className={buttonVariants({ size: 'lg', className: 'w-full' })}>
                {m.activity.viewBooking}
              </Link>
            </div>
          ) : (
            <>
              <SheetHeader>
                <SheetTitle>{m.activity.sheetTitle}</SheetTitle>
                <SheetDescription>
                  <bdi>{a.title}</bdi>
                  {session ? ` · ${fmt.sessionTime(session.startsAt, session.timezone)}` : ''}
                </SheetDescription>
              </SheetHeader>
              {book.error ? (
                <Alert variant="destructive" role="alert">
                  <AlertDescription>
                    {errorMessage(book.error)}
                    {book.error instanceof ApiError && book.error.code === 'WAITLIST_OFFER_PENDING' ? (
                      <>
                        {' '}
                        <Link href={`/${locale}/bookings?tab=waitlist`} className="font-semibold underline">
                          {m.offer.viewWaitlist}
                        </Link>
                      </>
                    ) : null}
                  </AlertDescription>
                </Alert>
              ) : null}
              <Field>
                <FieldLabel htmlFor="booking-note">{m.activity.note}</FieldLabel>
                <Textarea id="booking-note" value={note} maxLength={500} placeholder={m.activity.notePlaceholder} onChange={(e) => setNote(e.target.value)} />
              </Field>
              <Alert>
                <AlertTitle>{m.activity.next}</AlertTitle>
                <AlertDescription>{f(m.activity.nextBody, { club: a.club.name })}</AlertDescription>
              </Alert>
              <Button size="lg" onClick={() => book.mutate()} disabled={book.isPending || !session} data-testid="send-booking">
                {m.activity.send}
              </Button>
            </>
          )}
        </SheetContent>
      </Sheet>
    </Page>
  );
}

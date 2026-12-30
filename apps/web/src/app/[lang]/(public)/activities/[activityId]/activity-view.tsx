'use client';

import { ApiError, apiKey, flattenPages, idempotencyKey, unwrap, type components } from '@hobbi/api-client';
import { categoryName } from '@hobbi/i18n';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CalendarIcon, CheckIcon, MapPinIcon, TagIcon, WalletIcon } from 'lucide-react';
import Link from 'next/link';
import { useParams, usePathname } from 'next/navigation';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { cn } from 'cn';
import { CategoryArt, EmptyBlock, ListSkeleton, Page, useFormat, VerifiedMark } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { StatusBadge } from '@/components/status-badge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { useActivity, useClub, useSessions } from '@/features/club/hooks';
import { useClubFollow } from '@/features/club/use-club-follow';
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
  const clubId = activity.data?.club.id;
  const clubQuery = useClub(clubId ?? '', { enabled: !!clubId });
  const clubFollow = useClubFollow(clubId ?? '');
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

  const club = clubQuery.data;
  const logo = club?.logo?.status === 'approved' ? club.logo.url : null;
  const seatsClass = (left: number) => cn('shrink-0 whitespace-nowrap text-sm font-semibold', left <= 3 ? 'text-coral-ink' : 'text-primary');

  return (
    <Page wide>
      <div className="grid gap-8 lg:grid-cols-[1fr_340px]">
        <div className="flex min-w-0 flex-col gap-8">
          <div className="relative aspect-[16/9] overflow-hidden rounded-[var(--hb-radius-xl)] border border-border">
            {a.cover?.url && a.cover.status === 'approved' ? (
              // eslint-disable-next-line @next/next/no-img-element -- signed, expiring URLs
              <img src={a.cover.url} alt="" fetchPriority="high" className="size-full object-cover" />
            ) : (
              <CategoryArt slug={a.category.slug} seed={a.title.length} />
            )}
          </div>

          <header className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
              <Link href={`/${locale}/clubs/${a.club.id}`} className="font-medium text-foreground underline-offset-4 hover:underline" data-testid="activity-club">
                <bdi>{a.club.name}</bdi>
              </Link>
              {a.club.verified ? <VerifiedMark explain /> : null}
            </div>
            <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">
              <bdi>{a.title}</bdi>
            </h1>
            <ul className="mt-3 grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
              {session ? (
                <li className="flex items-start gap-2.5">
                  <CalendarIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span>
                    <span className="sr-only">{m.activity.when}: </span>
                    {fmt.sessionRange(session.startsAt, session.endsAt, session.timezone)}
                    <span className="block text-xs text-muted-foreground">{f(m.ui.localTime, { tz: session.timezone })}</span>
                  </span>
                </li>
              ) : null}
              {a.location ? (
                <li className="flex items-start gap-2.5">
                  <MapPinIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span>
                    <span className="sr-only">{m.activity.where}: </span>
                    <bdi>{a.location.name}</bdi>, <bdi>{a.location.city}</bdi>
                  </span>
                </li>
              ) : null}
              <li className="flex items-start gap-2.5">
                <WalletIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span>
                  <span className="sr-only">{m.activity.price}: </span>
                  {fmt.money(a.price)}
                  <span className="block text-xs text-muted-foreground">{m.activity.payNote}</span>
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <TagIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                <bdi>{categoryName(locale, a.category.slug, a.category.name)}</bdi>
              </li>
            </ul>
          </header>

          {a.description ? (
            <section className="flex flex-col gap-2 border-t border-border pt-8">
              <h2 className="text-lg font-semibold">{m.activity.about}</h2>
              <p className="max-w-[65ch] whitespace-pre-line text-muted-foreground" dir="auto">
                {a.description}
              </p>
            </section>
          ) : null}

          <section className="flex flex-col gap-3 border-t border-border pt-8" aria-labelledby="sessions">
            <h2 id="sessions" className="text-lg font-semibold">
              {m.activity.sessions}
            </h2>
            {sessions.isPending ? (
              <ListSkeleton rows={2} />
            ) : list.length === 0 ? (
              <p className="text-muted-foreground">{m.activity.noSessions}</p>
            ) : (
              <div className="flex flex-col divide-y divide-border overflow-hidden rounded-[var(--hb-radius-l)] border border-border bg-card" role="radiogroup" aria-labelledby="sessions">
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
                      className={cn(
                        'relative flex min-h-14 items-center justify-between gap-3 px-4 text-start transition-colors hover:bg-muted/50 focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                        on && 'bg-primary/5 before:absolute before:inset-y-0 before:start-0 before:w-1 before:bg-primary',
                      )}
                    >
                      <span className={cn('font-medium', on && 'text-primary')}>{fmt.sessionRange(s.startsAt, s.endsAt, s.timezone)}</span>
                      <span className="flex items-center gap-2">
                        {st.badge ? <ParticipationBadge state={st} /> : null}
                        <span className={seatsClass(left)}>{fmt.seats(left)}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          <section className="border-t border-border pt-8" aria-label={m.activity.club}>
            <div className="flex items-center gap-4 rounded-[var(--hb-radius-l)] border border-border bg-card p-4">
              <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-[var(--hb-radius-m)] border border-border bg-muted text-lg font-semibold text-muted-foreground">
                {logo ? (
                  // eslint-disable-next-line @next/next/no-img-element -- signed, expiring URLs
                  <img src={logo} alt="" loading="lazy" className="size-full object-cover" />
                ) : (
                  <span aria-hidden>{a.club.name.slice(0, 1).toUpperCase()}</span>
                )}
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <div className="flex flex-wrap items-center gap-x-1.5">
                  <Link href={`/${locale}/clubs/${a.club.id}`} className="line-clamp-2 font-semibold underline-offset-4 hover:underline">
                    <bdi>{a.club.name}</bdi>
                  </Link>
                  {a.club.verified ? <VerifiedMark /> : null}
                </div>
                {club?.description ? (
                  <p className="line-clamp-2 text-sm text-muted-foreground" dir="auto">
                    {club.description}
                  </p>
                ) : null}
              </div>
              {isExplorer && club ? (
                club.explorer?.following ? (
                  <Button variant="secondary" onClick={() => clubFollow.unfollow.mutate()} disabled={clubFollow.unfollow.isPending} data-testid="activity-club-unfollow">
                    <CheckIcon data-icon="inline-start" aria-hidden />
                    {m.clubProfile.following}
                  </Button>
                ) : (
                  <Button variant="outline" onClick={() => clubFollow.follow.mutate()} disabled={clubFollow.follow.isPending} data-testid="activity-club-follow">
                    {m.clubProfile.follow}
                  </Button>
                )
              ) : null}
            </div>
          </section>

          <div className="border-t border-border pt-8">
            <ClubReviews clubId={a.club.id} limit={3} title={m.publicReviews.title} layout="grid" />
          </div>
          {isExplorer ? (
            <div>
              <ReportButton targetType="activity" targetId={a.id} size="sm" testId="activity-report" />
            </div>
          ) : null}
        </div>
        <aside className="surface flex h-fit flex-col gap-4 rounded-[var(--hb-radius-l)] p-5 max-lg:fixed max-lg:inset-x-3 max-lg:bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+var(--hb-bottom-bar,0px))] max-lg:z-[var(--hb-z-nav)] max-lg:gap-3 max-lg:p-4 lg:sticky lg:top-20">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold">{fmt.money(a.price)}</span>
            {session ? <span className={seatsClass(session.availableSeats ?? 0)}>{fmt.seats(session.availableSeats)}</span> : null}
          </div>
          {session ? (
            <div className="flex flex-col gap-1 max-lg:hidden">
              <span className="text-sm font-medium">{m.activity.session}</span>
              <span className="rounded-[var(--hb-radius-m)] bg-muted px-3 py-2 text-sm" data-testid="activity-selected-session">
                {fmt.sessionRange(session.startsAt, session.endsAt, session.timezone)}
              </span>
            </div>
          ) : null}
          {action()}
        </aside>
      </div>
      <div className="h-24 lg:hidden" aria-hidden />

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side={dir === 'rtl' ? 'left' : 'right'} className="surface surface-raised flex w-full flex-col gap-4 p-6 sm:max-w-md">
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

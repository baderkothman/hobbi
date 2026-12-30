'use client';

import { apiKey, flattenPages, nextCursor, unwrap, type components } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRightIcon, TicketIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmButton, EmptyBlock, ListSkeleton, LoadMore, Page, PageHeader, useFormat } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { StatusBadge } from '@/components/status-badge';
import { AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Button, buttonVariants } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { participationKey } from '@/features/participation';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

type Booking = components['schemas']['BookingView'];
type Entry = components['schemas']['WaitlistEntryView'];
const TABS = ['upcoming', 'past', 'waitlist'] as const;
type Tab = (typeof TABS)[number];

/** E07: upcoming soonest first, past most recent first, and active waitlist places with their offers. */
export default function MyBookingsPage() {
  const { m } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const requested = useSearchParams().get('tab');
  const tab: Tab = TABS.find((t) => t === requested) ?? 'upcoming';
  return (
    <Page wide>
      <PageHeader title={m.bookings.title} />
      <NextUp />
      <Tabs value={tab} onValueChange={(v) => router.replace(`${pathname}?tab=${v}`, { scroll: false })}>
        <TabsList>
          {TABS.map((t) => (
            <TabsTrigger key={t} value={t} className="min-h-10 px-4">
              {m.bookings.tabs[t]}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {tab === 'waitlist' ? <WaitlistList /> : <BookingList when={tab} />}
    </Page>
  );
}

/**
 * What needs attention first (UI-UX plan P1.5): an open waitlist offer with its deadline, and the
 * nearest approved session in the next 48 hours with its ticket. Both come from the same lists below.
 */
function NextUp() {
  const { m, f, locale } = useI18n();
  const fmt = useFormat();
  const upcoming = useQuery({
    queryKey: apiKey('/v1/me/bookings', { query: { when: 'upcoming', limit: 5 } }),
    queryFn: () => unwrap(api().GET('/v1/me/bookings', { params: { query: { when: 'upcoming', limit: 5 } } })),
  });
  const offers = useQuery({
    queryKey: apiKey('/v1/me/waitlist-entries', { query: { active: 'true', limit: 10 } }),
    queryFn: () => unwrap(api().GET('/v1/me/waitlist-entries', { params: { query: { active: 'true', limit: 10 } } })),
  });
  const [now] = useState(() => Date.now());
  const next = upcoming.data?.data.find((b) => b.status === 'approved' && Date.parse(b.session.startsAt) - now < 48 * 3_600_000);
  const offer = offers.data?.data.find((e) => e.status === 'offered' && e.offerExpiresAt && Date.parse(e.offerExpiresAt) > now);
  if (!next && !offer) return null;
  return (
    <section className="grid gap-3 md:grid-cols-2" aria-label={m.nextUp.label} data-testid="next-up">
      {offer ? (
        <div className="flex flex-col gap-3 rounded-[var(--hb-radius-l)] bg-yellow-soft p-4 text-yellow-ink" data-testid="next-up-offer">
          <div className="flex items-start justify-between gap-2">
            <span className="font-semibold">{m.nextUp.offerTitle}</span>
            <StatusBadge domain="waitlist" status="offered" />
          </div>
          <span className="text-sm text-foreground">
            <bdi>{offer.activity.title}</bdi> · {fmt.sessionTime(offer.session.startsAt, offer.session.timezone)}
          </span>
          <span className="text-sm font-semibold">{f(m.nextUp.offerBody, { time: fmt.date(offer.offerExpiresAt!) })}</span>
          <Link href={`/${locale}/waitlist/${offer.id}?session=${offer.session.id}`} className={buttonVariants({ className: 'self-start' })}>
            {m.nextUp.offerAction}
          </Link>
        </div>
      ) : null}
      {next ? (
        <div className="flex flex-col gap-3 rounded-[var(--hb-radius-l)] border border-teal-100 bg-card p-4" data-testid="next-up-booking">
          <div className="flex items-start justify-between gap-2">
            <h2 className="text-base font-semibold">{m.nextUp.label}</h2>
            <StatusBadge domain="booking" status="approved" />
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="font-semibold">
              <bdi>{next.activity.title}</bdi>
            </span>
            <span className="text-sm">{fmt.sessionTime(next.session.startsAt, next.session.timezone)}</span>
            <span className="text-sm text-muted-foreground">
              <bdi>{next.club.name}</bdi>
            </span>
          </div>
          <Link href={`/${locale}/bookings/${next.id}/ticket`} className={buttonVariants({ className: 'self-start' })} data-testid="next-up-ticket">
            <TicketIcon data-icon="inline-start" aria-hidden />
            {m.nextUp.ticket}
          </Link>
        </div>
      ) : null}
    </section>
  );
}

function BookingList({ when }: { when: 'upcoming' | 'past' }) {
  const { m, locale } = useI18n();
  const query = { when };
  const bookings = useInfiniteQuery({
    queryKey: apiKey('/v1/me/bookings', { query }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/me/bookings', { params: { query: { ...query, cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
  });
  const list = flattenPages(bookings.data?.pages);
  if (bookings.isPending) return <ListSkeleton />;
  if (bookings.isError) return <ErrorState error={bookings.error} onRetry={() => void bookings.refetch()} />;
  if (list.length === 0)
    return when === 'upcoming' ? (
      <EmptyBlock
        title={m.bookings.empty}
        body={m.bookings.emptyBody}
        action={
          <Link href={`/${locale}/discover`} className={buttonVariants()}>
            {m.bookings.find}
          </Link>
        }
      />
    ) : (
      <EmptyBlock title={m.bookings.pastEmpty} />
    );
  return (
    <>
      <ul className="flex flex-col gap-3">
        {list.map((b) => (
          <BookingRow key={b.id} booking={b} />
        ))}
      </ul>
      <LoadMore query={bookings} />
    </>
  );
}

function BookingRow({ booking: b }: { booking: Booking }) {
  const { locale } = useI18n();
  const fmt = useFormat();
  return (
    <li>
      <Link
        href={`/${locale}/bookings/${b.id}`}
        className="flex min-h-16 items-center gap-4 rounded-[var(--hb-radius-l)] border border-border bg-card p-4 transition-colors hover:bg-muted/50"
        data-testid="my-booking"
      >
        {/* The day block (FD-16): weekday and date in the venue's time zone. */}
        <span className="flex w-14 shrink-0 flex-col items-center rounded-[var(--hb-radius-m)] border border-border py-1.5" aria-hidden suppressHydrationWarning>
          <span className="text-xs font-semibold text-muted-foreground">{fmt.sessionTime(b.session.startsAt, b.session.timezone, { weekday: 'short' })}</span>
          <span className="font-heading text-xl leading-6 font-bold">{fmt.sessionTime(b.session.startsAt, b.session.timezone, { day: 'numeric' })}</span>
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="truncate font-semibold">
            <bdi>{b.activity.title}</bdi>
          </span>
          <span className="text-sm text-muted-foreground">
            <bdi>{b.club.name}</bdi>
          </span>
          <span className="text-sm">{fmt.sessionTime(b.session.startsAt, b.session.timezone)}</span>
        </div>
        <StatusBadge domain="booking" status={b.status} />
        <ChevronRightIcon className="size-5 shrink-0 text-muted-foreground rtl:-scale-x-100" aria-hidden />
      </Link>
    </li>
  );
}

function WaitlistList() {
  const { m, f, locale, errorMessage } = useI18n();
  const fmt = useFormat();
  const queryClient = useQueryClient();
  const query = { active: 'true' } as const;
  const entries = useInfiniteQuery({
    queryKey: apiKey('/v1/me/waitlist-entries', { query }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/me/waitlist-entries', { params: { query: { ...query, cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
  });
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/me/waitlist-entries') }),
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/me/bookings') }),
      queryClient.invalidateQueries({ queryKey: participationKey }),
    ]);
  const accept = useMutation({
    mutationFn: (e: Entry) => unwrap(api().POST('/v1/waitlist-entries/{entryId}/accept', { params: { path: { entryId: e.id } } })),
    onSuccess: async () => {
      toast.success(m.bookings.accepted);
      await refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const decline = useMutation({
    mutationFn: (e: Entry) => unwrap(api().POST('/v1/waitlist-entries/{entryId}/decline', { params: { path: { entryId: e.id } } })),
    onSuccess: refresh,
    onError: (e) => toast.error(errorMessage(e)),
  });
  const leave = useMutation({
    mutationFn: (e: Entry) => unwrap(api().DELETE('/v1/waitlist-entries/{entryId}', { params: { path: { entryId: e.id } } })),
    onSuccess: refresh,
    onError: (e) => toast.error(errorMessage(e)),
  });

  const list = flattenPages(entries.data?.pages);
  if (entries.isPending) return <ListSkeleton />;
  if (entries.isError) return <ErrorState error={entries.error} onRetry={() => void entries.refetch()} />;
  if (list.length === 0) return <EmptyBlock title={m.bookings.waitlistEmpty} />;
  return (
    <>
      <ul className="flex flex-col gap-3">
        {list.map((e) => (
          <li key={e.id} className="flex flex-col gap-3 rounded-[var(--hb-radius-l)] border border-border bg-card p-4" data-testid="waitlist-entry">
            <div className="flex items-start gap-3">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <Link href={`/${locale}/waitlist/${e.id}?session=${e.session.id}`} className="truncate font-semibold underline-offset-4 hover:underline" data-testid="waitlist-open">
                  <bdi>{e.activity.title}</bdi>
                </Link>
                <span className="text-sm">{fmt.sessionTime(e.session.startsAt, e.session.timezone)}</span>
                {e.status === 'waiting' && e.position ? <span className="text-sm text-muted-foreground">{f(m.bookings.position, { n: fmt.number(e.position) })}</span> : null}
                {e.status === 'offered' && e.offerExpiresAt ? <span className="text-sm font-semibold">{f(m.bookings.offerExpires, { time: fmt.date(e.offerExpiresAt) })}</span> : null}
              </div>
              <StatusBadge domain="waitlist" status={e.status} />
            </div>
            {e.status === 'offered' ? (
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => accept.mutate(e)} disabled={accept.isPending}>
                  {m.bookings.accept}
                </Button>
                <Button variant="secondary" onClick={() => decline.mutate(e)} disabled={decline.isPending}>
                  {m.bookings.decline}
                </Button>
              </div>
            ) : e.status === 'waiting' ? (
              <ConfirmButton
                trigger={
                  <AlertDialogTrigger asChild>
                    <Button variant="ghost" className="self-start">
                      {m.bookings.leave}
                    </Button>
                  </AlertDialogTrigger>
                }
                title={m.bookings.leave}
                body={m.bookings.leaveBody}
                confirmLabel={m.bookings.leave}
                onConfirm={() => leave.mutate(e)}
                pending={leave.isPending}
              />
            ) : null}
          </li>
        ))}
      </ul>
      <LoadMore query={entries} />
    </>
  );
}

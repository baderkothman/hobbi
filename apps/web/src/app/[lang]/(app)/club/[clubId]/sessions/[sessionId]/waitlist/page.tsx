'use client';

import { apiKey, flattenPages, nextCursor, unwrap, type components } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { ConfirmButton, EmptyBlock, ListSkeleton, LoadMore, Page, PageHeader, useFormat } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { StatusBadge } from '@/components/status-badge';
import { AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useSessions } from '@/features/club/hooks';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

type Entry = components['schemas']['WaitlistEntryView'];
const FILTERS = ['waiting', 'offered', 'all'] as const;

/**
 * C12: the session's waitlist. Freed seats are offered automatically (BR-WL-3); staff can also offer
 * a free seat to anyone waiting, in any order (BR-WL-4), which only makes sense while a seat is
 * free, and remove an entry. Accepting an offer still creates a pending booking (BR-WL-6).
 */
export default function SessionWaitlist() {
  const { clubId, sessionId } = useParams<{ clubId: string; sessionId: string }>();
  const { m, f, locale, errorMessage } = useI18n();
  const fmt = useFormat();
  const router = useRouter();
  const queryClient = useQueryClient();
  const requested = useSearchParams().get('status');
  const filter = FILTERS.find((x) => x === requested) ?? 'waiting';
  const query = filter === 'all' ? {} : { status: filter };
  const entries = useInfiniteQuery({
    queryKey: apiKey('/v1/sessions/{sessionId}/waitlist-entries', { path: { sessionId }, query }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/sessions/{sessionId}/waitlist-entries', { params: { path: { sessionId }, query: { ...query, cursor: pageParam, limit: 50 } } })),
    getNextPageParam: nextCursor,
  });
  const list = flattenPages(entries.data?.pages);
  const sessions = useSessions(list[0]?.activity.id ?? '', {});
  const session = flattenPages(sessions.data?.pages).find((s) => s.id === sessionId);
  const free = session?.availableSeats ?? 0;

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/sessions/{sessionId}/waitlist-entries') }),
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/activities/{activityId}/sessions') }),
    ]);
  const offer = useMutation({
    mutationFn: (e: Entry) => unwrap(api().POST('/v1/waitlist-entries/{entryId}/offer', { params: { path: { entryId: e.id } } })),
    onSuccess: async (_, e) => {
      toast.success(f(m.sessionWaitlist.offered, { name: e.user?.displayName ?? '' }));
      await refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (e: Entry) => unwrap(api().DELETE('/v1/waitlist-entries/{entryId}', { params: { path: { entryId: e.id } } })),
    onSuccess: async () => {
      toast.success(m.sessionWaitlist.removed);
      await refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const base = `/${locale}/club/${clubId}/sessions/${sessionId}/waitlist`;

  return (
    <Page>
      <PageHeader title={m.sessionWaitlist.title} lead={m.sessionWaitlist.lead} backHref={`/${locale}/club/${clubId}/sessions/${sessionId}`} />
      <Tabs value={filter} onValueChange={(v) => router.replace(`${base}?status=${v}`)}>
        <TabsList>
          {FILTERS.map((x) => (
            <TabsTrigger key={x} value={x} className="min-h-10 px-4">
              {m.sessionWaitlist.filter[x]}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {session && free === 0 && list.some((e) => e.status === 'waiting') ? (
        <Alert>
          <AlertDescription>{m.sessionWaitlist.noFreeSeat}</AlertDescription>
        </Alert>
      ) : null}
      {entries.isPending ? (
        <ListSkeleton />
      ) : entries.isError ? (
        <ErrorState error={entries.error} onRetry={() => void entries.refetch()} />
      ) : list.length === 0 ? (
        <EmptyBlock title={m.sessionWaitlist.empty} body={m.sessionWaitlist.emptyBody} />
      ) : (
        <ul className="flex flex-col gap-3">
          {list.map((e) => (
            <li key={e.id} className="flex flex-col gap-3 rounded-[var(--hb-radius-l)] border border-border bg-card p-4" data-testid="waitlist-person">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex flex-col gap-0.5">
                  <bdi className="font-semibold">{e.user?.displayName}</bdi>
                  {e.status === 'waiting' && e.position ? <span className="text-sm">{f(m.sessionWaitlist.position, { n: fmt.number(e.position) })}</span> : null}
                  {e.status === 'offered' && e.offerExpiresAt ? <span className="text-sm">{f(m.sessionWaitlist.offerUntil, { time: fmt.date(e.offerExpiresAt) })}</span> : null}
                </div>
                <StatusBadge domain="waitlist" status={e.status} />
              </div>
              {e.status === 'waiting' || e.status === 'offered' ? (
                <div className="flex flex-wrap gap-3">
                  {e.status === 'waiting' && free > 0 ? (
                    <Button onClick={() => offer.mutate(e)} disabled={offer.isPending} data-testid="waitlist-offer">
                      {m.sessionWaitlist.offer}
                    </Button>
                  ) : null}
                  <ConfirmButton
                    trigger={
                      <AlertDialogTrigger asChild>
                        <Button variant="ghost" className="text-destructive" data-testid="waitlist-remove">
                          {m.sessionWaitlist.remove}
                        </Button>
                      </AlertDialogTrigger>
                    }
                    title={f(m.sessionWaitlist.removeTitle, { name: e.user?.displayName ?? '' })}
                    body={m.sessionWaitlist.removeBody}
                    confirmLabel={m.sessionWaitlist.remove}
                    onConfirm={() => remove.mutate(e)}
                  />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <LoadMore query={entries} />
    </Page>
  );
}

'use client';

import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { EmptyBlock, ListSkeleton, LoadMore, Page, PageHeader, useFormat } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

/** E26: the people this account blocked, newest first, with unblock. Unblocking does not restore follows (BR-SAF-1). */
export default function BlockedPeople() {
  const { m, f, locale, errorMessage } = useI18n();
  const fmt = useFormat();
  const queryClient = useQueryClient();
  const blocks = useInfiniteQuery({
    queryKey: apiKey('/v1/me/blocks'),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/me/blocks', { params: { query: { cursor: pageParam, limit: 50 } } })),
    getNextPageParam: nextCursor,
  });
  const unblock = useMutation({
    mutationFn: (person: { id: string; displayName: string }) => unwrap(api().DELETE('/v1/users/{userId}/block', { params: { path: { userId: person.id } } })),
    onSuccess: async (_, person) => {
      toast.success(f(m.safety.unblocked, { name: person.displayName }));
      await Promise.all([queryClient.invalidateQueries({ queryKey: apiKey('/v1/me/blocks') }), queryClient.invalidateQueries({ queryKey: apiKey('/v1/users/{userId}') })]);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const list = flattenPages(blocks.data?.pages);
  return (
    <Page>
      <PageHeader title={m.safety.blockedTitle} lead={m.safety.blockedLead} backHref={`/${locale}/settings`} />
      {blocks.isPending ? (
        <ListSkeleton rows={2} />
      ) : blocks.isError ? (
        <ErrorState error={blocks.error} onRetry={() => void blocks.refetch()} />
      ) : list.length === 0 ? (
        <EmptyBlock title={m.safety.blockedEmpty} body={m.safety.blockedEmptyBody} />
      ) : (
        <ul className="flex flex-col gap-2">
          {list.map((b) => (
            <li key={b.id} className="flex items-center gap-3 rounded-[var(--hb-radius-m)] border border-border bg-card p-3" data-testid="blocked-person">
              <span className="flex flex-1 flex-col">
                <bdi className="font-semibold">{b.displayName}</bdi>
                <span className="text-sm text-muted-foreground">{f(m.safety.blockedSince, { time: fmt.date(b.blockedAt) })}</span>
              </span>
              <Button variant="secondary" onClick={() => unblock.mutate(b)} disabled={unblock.isPending} data-testid="unblock">
                {m.safety.unblock}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <LoadMore query={blocks} />
    </Page>
  );
}

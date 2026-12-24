'use client';

import { apiKey, flattenPages, nextCursor, unwrap, type components } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { toast } from 'sonner';
import { ConfirmButton, EmptyBlock, ListSkeleton, LoadMore, Page, PageHeader, useFormat } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

type Membership = components['schemas']['MembershipView'];

/** C14: requests to join (approval-mode communities, BR-COM-6), oldest first; current members. */
export default function Members() {
  const { clubId } = useParams<{ clubId: string }>();
  const { m, f, errorMessage } = useI18n();
  const fmt = useFormat();
  const queryClient = useQueryClient();
  const params = { path: { clubId } };
  const requests = useInfiniteQuery({
    queryKey: apiKey('/v1/clubs/{clubId}/membership-requests', params),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/clubs/{clubId}/membership-requests', { params: { ...params, query: { cursor: pageParam, limit: 50 } } })),
    getNextPageParam: nextCursor,
  });
  const members = useInfiniteQuery({
    queryKey: apiKey('/v1/clubs/{clubId}/members', params),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/clubs/{clubId}/members', { params: { ...params, query: { cursor: pageParam, limit: 50 } } })),
    getNextPageParam: nextCursor,
  });
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/membership-requests') }),
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/members') }),
    ]);
  const onError = (e: unknown) => toast.error(errorMessage(e));
  const approve = useMutation({
    mutationFn: (r: Membership) => unwrap(api().POST('/v1/membership-requests/{requestId}/approve', { params: { path: { requestId: r.id } } })),
    onSuccess: async (_, r) => {
      toast.success(f(m.members.approved, { name: r.person?.displayName ?? '' }));
      await refresh();
    },
    onError,
  });
  const reject = useMutation({
    mutationFn: (r: Membership) => unwrap(api().POST('/v1/membership-requests/{requestId}/reject', { params: { path: { requestId: r.id } } })),
    onSuccess: async () => {
      toast.success(m.members.rejected);
      await refresh();
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: (userId: string) => unwrap(api().DELETE('/v1/clubs/{clubId}/members/{userId}', { params: { path: { clubId, userId } } })),
    onSuccess: refresh,
    onError,
  });
  const pending = flattenPages(requests.data?.pages);
  const current = flattenPages(members.data?.pages);

  return (
    <Page>
      <PageHeader title={m.members.title} />
      <section aria-labelledby="requests" className="flex flex-col gap-3">
        <h2 id="requests" className="text-lg font-semibold">
          {m.members.requests}
        </h2>
        {requests.isPending ? (
          <ListSkeleton rows={2} />
        ) : requests.isError ? (
          <ErrorState error={requests.error} onRetry={() => void requests.refetch()} />
        ) : pending.length === 0 ? (
          <EmptyBlock title={m.members.noRequests} body={m.members.noRequestsBody} />
        ) : (
          <ul className="flex flex-col gap-2">
            {pending.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-3 rounded-[var(--hb-radius-l)] border border-border bg-card p-4" data-testid="membership-request">
                <div className="flex min-w-0 flex-1 flex-col">
                  <bdi className="font-semibold">{r.person?.displayName ?? ''}</bdi>
                  <span className="text-sm text-muted-foreground">{fmt.date(r.createdAt)}</span>
                </div>
                <Button onClick={() => approve.mutate(r)} disabled={approve.isPending} data-testid="membership-approve">
                  {m.members.approve}
                </Button>
                <Button variant="secondary" onClick={() => reject.mutate(r)} disabled={reject.isPending}>
                  {m.members.reject}
                </Button>
              </li>
            ))}
          </ul>
        )}
        <LoadMore query={requests} />
      </section>
      <section aria-labelledby="current" className="flex flex-col gap-3">
        <h2 id="current" className="text-lg font-semibold">
          {m.members.current}
        </h2>
        {members.isPending ? (
          <ListSkeleton rows={2} />
        ) : current.length === 0 ? (
          <p className="text-muted-foreground">{m.members.noMembers}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {current.map((x) => (
              <li key={x.id} className="flex items-center gap-3 rounded-[var(--hb-radius-m)] border border-border bg-card p-3" data-testid="member">
                <bdi className="flex-1 font-medium">{x.person?.displayName ?? ''}</bdi>
                <ConfirmButton
                  trigger={
                    <AlertDialogTrigger asChild>
                      <Button variant="ghost" className="text-destructive">
                        {m.members.remove}
                      </Button>
                    </AlertDialogTrigger>
                  }
                  title={f(m.members.removeTitle, { name: x.person?.displayName ?? '' })}
                  body={m.members.removeBody}
                  confirmLabel={m.members.remove}
                  onConfirm={() => x.person && remove.mutate(x.person.id)}
                />
              </li>
            ))}
          </ul>
        )}
        <LoadMore query={members} />
      </section>
    </Page>
  );
}

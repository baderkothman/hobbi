'use client';

import { apiKey, flattenPages, nextCursor, unwrap, type components } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { toast } from 'sonner';
import { ConfirmButton, EmptyBlock, ListSkeleton, LoadMore, Page, PageHeader, useFormat } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { StatusBadge } from '@/components/status-badge';
import { AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Filters, FilterSelect, oneOf, Row, SearchBox, useUrlFilters } from '@/features/admin/ui';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

type S = components['schemas'];
const STATUSES: S['ActivityStatus'][] = ['draft', 'published', 'unpublished', 'archived'];

/**
 * AD06: every activity with its summary, and unpublishing with a reason (BR-ACT-3), which locks it.
 * There is no admin detail view for unpublished or draft activities (G-01): the title links to the
 * public page only while published, and reports about activities are one click away.
 */
export default function AdminActivities() {
  const { m, f, locale, catalog, errorMessage } = useI18n();
  const fmt = useFormat();
  const queryClient = useQueryClient();
  const filters = useUrlFilters();
  const q = filters.get('q') ?? '';
  const status = oneOf(STATUSES, filters.get('status'));
  const clubId = filters.get('clubId');
  const locked = filters.get('locked') === '1';
  const query = { ...(q ? { q } : {}), ...(status ? { status } : {}), ...(clubId ? { clubId } : {}), ...(locked ? { unpublishedByAdmin: 'true' } : {}) };
  const activities = useInfiniteQuery({
    queryKey: apiKey('/v1/admin/activities', { query }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/admin/activities', { params: { query: { ...query, cursor: pageParam, limit: 50 } } })),
    getNextPageParam: nextCursor,
  });
  const unpublish = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => unwrap(api().POST('/v1/admin/activities/{activityId}/unpublish', { params: { path: { activityId: id } }, body: { reason } })),
    onSuccess: async () => {
      toast.success(m.admin.unpublished);
      await queryClient.invalidateQueries({ queryKey: apiKey('/v1/admin/activities') });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const list = flattenPages(activities.data?.pages);
  return (
    <Page wide>
      <PageHeader
        title={m.admin.activitiesTitle}
        lead={m.admin.activitiesLead}
        actions={
          <Link href={`/${locale}/admin/reports?status=queue&type=activity`} className="text-sm font-medium underline-offset-4 hover:underline">
            {m.admin.activityReports}
          </Link>
        }
      />
      <Filters>
        <SearchBox value={q} onChange={(v) => filters.set({ q: v })} placeholder={m.admin.searchActivities} label={m.admin.search} testId="admin-activities-search" />
        <FilterSelect value={status} options={STATUSES.map((s) => ({ value: s, label: catalog.status.activity[s] }))} allLabel={m.admin.allStatuses} label={m.admin.allStatuses} onChange={(v) => filters.set({ status: v })} />
        <label className="flex min-h-10 items-center gap-2 text-sm">
          <Checkbox checked={locked} onCheckedChange={(v) => filters.set({ locked: v === true ? '1' : undefined })} />
          {m.admin.lockedOnly}
        </label>
        {clubId ? (
          <Button variant="ghost" onClick={() => filters.set({ clubId: undefined })}>
            {m.admin.filteredClub} · {m.admin.clearFilter}
          </Button>
        ) : null}
      </Filters>
      {activities.isPending ? (
        <ListSkeleton />
      ) : activities.isError ? (
        <ErrorState error={activities.error} onRetry={() => void activities.refetch()} />
      ) : list.length === 0 ? (
        <EmptyBlock title={m.admin.activitiesEmpty} />
      ) : (
        <ul className="flex flex-col gap-2">
          {list.map((a) => (
            <Row key={a.id} testId="admin-activity">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  {a.status === 'published' ? (
                    <Link href={`/${locale}/activities/${a.id}`} className="font-semibold underline-offset-4 hover:underline">
                      <bdi>{a.title}</bdi>
                    </Link>
                  ) : (
                    <bdi className="font-semibold">{a.title}</bdi>
                  )}
                  <StatusBadge domain="activity" status={a.status} />
                  {a.unpublishedByAdmin ? <span className="rounded-full bg-muted px-2.5 py-0.5 text-sm" data-testid="admin-activity-locked">{m.admin.locked}</span> : null}
                </div>
                <span className="text-sm text-muted-foreground">
                  <Link href={`/${locale}/admin/clubs/${a.club.id}`} className="underline-offset-4 hover:underline">
                    <bdi>{a.club.name}</bdi>
                  </Link>
                  {' · '}
                  {a.nextSessionAt ? f(m.admin.nextSession, { time: fmt.date(a.nextSessionAt) }) : m.admin.noSession}
                </span>
              </div>
              {a.status === 'published' ? (
                <ConfirmButton
                  trigger={
                    <AlertDialogTrigger asChild>
                      <Button variant="destructive" size="sm" data-testid="admin-activity-unpublish">
                        {m.admin.unpublish}
                      </Button>
                    </AlertDialogTrigger>
                  }
                  title={m.admin.unpublishTitle}
                  body={m.admin.unpublishBody}
                  confirmLabel={m.admin.unpublish}
                  reasonLabel={m.admin.reasonLabel}
                  reasonMinLength={3}
                  pending={unpublish.isPending}
                  onConfirm={(reason) => unpublish.mutate({ id: a.id, reason })}
                />
              ) : null}
            </Row>
          ))}
        </ul>
      )}
      <LoadMore query={activities} />
    </Page>
  );
}

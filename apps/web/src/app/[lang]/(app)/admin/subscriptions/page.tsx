'use client';

import { apiKey, flattenPages, nextCursor, unwrap, type components } from '@hobbi/api-client';
import { useInfiniteQuery } from '@tanstack/react-query';
import { EmptyBlock, ListSkeleton, LoadMore, Page, PageHeader, useFormat } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { StatusBadge } from '@/components/status-badge';
import { Filters, FilterSelect, oneOf, RowLink, useUrlFilters } from '@/features/admin/ui';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

type S = components['schemas'];
const STATUSES: S['SubscriptionStatus'][] = ['inactive', 'active', 'past_due', 'canceled'];

/** AD14: each club's subscription as recorded (Q-07: by hand until billing); each row opens AD05, where it is changed. */
export default function AdminSubscriptions() {
  const { m, f, locale, catalog } = useI18n();
  const fmt = useFormat();
  const filters = useUrlFilters();
  const status = oneOf(STATUSES, filters.get('status'));
  const query = status ? { status } : {};
  const subs = useInfiniteQuery({
    queryKey: apiKey('/v1/admin/subscriptions', { query }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/admin/subscriptions', { params: { query: { ...query, cursor: pageParam, limit: 50 } } })),
    getNextPageParam: nextCursor,
  });
  const list = flattenPages(subs.data?.pages);
  return (
    <Page wide>
      <PageHeader title={m.admin.subscriptionsTitle} lead={m.admin.subscriptionsLead} />
      <Filters>
        <FilterSelect value={status} options={STATUSES.map((s) => ({ value: s, label: catalog.status.subscription[s] }))} allLabel={m.admin.allStatuses} label={m.admin.allStatuses} onChange={(v) => filters.set({ status: v })} />
      </Filters>
      {subs.isPending ? (
        <ListSkeleton />
      ) : subs.isError ? (
        <ErrorState error={subs.error} onRetry={() => void subs.refetch()} />
      ) : list.length === 0 ? (
        <EmptyBlock title={m.admin.subscriptionsEmpty} />
      ) : (
        <ul className="flex flex-col gap-2">
          {list.map((s) => (
            <RowLink key={s.club.id} href={`/${locale}/admin/clubs/${s.club.id}`} testId="admin-subscription">
              <bdi className="font-semibold">{s.club.name}</bdi>
              <StatusBadge domain="subscription" status={s.status} />
              {s.currentPeriodEnd ? <span className="text-sm text-muted-foreground">{`${m.admin.periodEnd}: ${fmt.date(s.currentPeriodEnd, { dateStyle: 'medium' })}`}</span> : null}
              {s.cancelAtPeriodEnd ? <span className="rounded-full bg-muted px-2.5 py-0.5 text-sm">{m.admin.cancelAtPeriodEnd}</span> : null}
              <span className="ms-auto text-sm text-muted-foreground">{f(m.admin.updatedAt, { time: fmt.date(s.updatedAt) })}</span>
            </RowLink>
          ))}
        </ul>
      )}
      <LoadMore query={subs} />
    </Page>
  );
}

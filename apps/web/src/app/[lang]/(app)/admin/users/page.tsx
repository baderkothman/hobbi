'use client';

import { apiKey, flattenPages, nextCursor, unwrap, type components } from '@hobbi/api-client';
import { useInfiniteQuery } from '@tanstack/react-query';
import { EmptyBlock, ListSkeleton, LoadMore, Page, PageHeader, useFormat } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { StatusBadge } from '@/components/status-badge';
import { Filters, FilterSelect, oneOf, RowLink, SearchBox, useUrlFilters } from '@/features/admin/ui';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

type S = components['schemas'];
const TYPES: S['AccountType'][] = ['explorer', 'club', 'admin'];
const STATUSES: S['AccountStatus'][] = ['active', 'suspended', 'pending_deletion', 'deleted'];

/** AD02: every account, newest first, by name/username/email, account type and status. */
export default function AdminUsers() {
  const { m, f, locale, catalog } = useI18n();
  const fmt = useFormat();
  const filters = useUrlFilters();
  const q = filters.get('q') ?? '';
  const accountType = oneOf(TYPES, filters.get('type'));
  const status = oneOf(STATUSES, filters.get('status'));
  const query = { ...(q ? { q } : {}), ...(accountType ? { accountType } : {}), ...(status ? { status } : {}) };
  const users = useInfiniteQuery({
    queryKey: apiKey('/v1/admin/users', { query }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/admin/users', { params: { query: { ...query, cursor: pageParam, limit: 50 } } })),
    getNextPageParam: nextCursor,
  });
  const list = flattenPages(users.data?.pages);
  return (
    <Page wide>
      <PageHeader title={m.admin.usersTitle} lead={m.admin.usersLead} />
      <Filters>
        <SearchBox value={q} onChange={(v) => filters.set({ q: v })} placeholder={m.admin.searchPeople} label={m.admin.search} testId="admin-users-search" />
        <FilterSelect value={accountType} options={TYPES.map((t) => ({ value: t, label: catalog.accountType[t] }))} allLabel={m.admin.allTypes} label={m.admin.allTypes} onChange={(v) => filters.set({ type: v })} />
        <FilterSelect value={status} options={STATUSES.map((s) => ({ value: s, label: catalog.status.account[s] }))} allLabel={m.admin.allStatuses} label={m.admin.allStatuses} onChange={(v) => filters.set({ status: v })} testId="admin-users-status" />
      </Filters>
      {users.isPending ? (
        <ListSkeleton />
      ) : users.isError ? (
        <ErrorState error={users.error} onRetry={() => void users.refetch()} />
      ) : list.length === 0 ? (
        <EmptyBlock title={m.admin.usersEmpty} />
      ) : (
        <ul className="flex flex-col gap-2">
          {list.map((u) => (
            <RowLink key={u.id} href={`/${locale}/admin/users/${u.id}`} testId="admin-user">
              <bdi className="font-semibold">{u.displayName}</bdi>
              <span className="text-sm text-muted-foreground">
                <bdi>{u.email}</bdi>
              </span>
              <span className="rounded-full bg-muted px-2.5 py-0.5 text-sm">{catalog.accountType[u.accountType]}</span>
              <StatusBadge domain="account" status={u.status} />
              <span className="ms-auto text-sm text-muted-foreground">{f(m.admin.joined, { time: fmt.date(u.createdAt, { dateStyle: 'medium' }) })}</span>
            </RowLink>
          ))}
        </ul>
      )}
      <LoadMore query={users} />
    </Page>
  );
}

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
const STATUSES = ['active', 'suspended'] as const;
const VERIFICATION: S['ClubVerificationStatus'][] = ['unverified', 'pending', 'needs_info', 'verified', 'rejected'];

/** AD04: every club, newest first, by name, status and verification. */
export default function AdminClubs() {
  const { m, f, locale, catalog } = useI18n();
  const fmt = useFormat();
  const filters = useUrlFilters();
  const q = filters.get('q') ?? '';
  const status = oneOf(STATUSES, filters.get('status'));
  const verificationStatus = oneOf(VERIFICATION, filters.get('verification'));
  const query = { ...(q ? { q } : {}), ...(status ? { status } : {}), ...(verificationStatus ? { verificationStatus } : {}) };
  const clubs = useInfiniteQuery({
    queryKey: apiKey('/v1/admin/clubs', { query }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/admin/clubs', { params: { query: { ...query, cursor: pageParam, limit: 50 } } })),
    getNextPageParam: nextCursor,
  });
  const list = flattenPages(clubs.data?.pages);
  return (
    <Page wide>
      <PageHeader title={m.admin.clubsTitle} lead={m.admin.clubsLead} />
      <Filters>
        <SearchBox value={q} onChange={(v) => filters.set({ q: v })} placeholder={m.admin.searchClubs} label={m.admin.search} testId="admin-clubs-search" />
        <FilterSelect value={status} options={STATUSES.map((s) => ({ value: s, label: catalog.status.account[s] }))} allLabel={m.admin.allStatuses} label={m.admin.allStatuses} onChange={(v) => filters.set({ status: v })} />
        <FilterSelect
          value={verificationStatus}
          options={VERIFICATION.map((s) => ({ value: s, label: catalog.status.verification[s] }))}
          allLabel={m.admin.allVerification}
          label={m.admin.allVerification}
          onChange={(v) => filters.set({ verification: v })}
        />
      </Filters>
      {clubs.isPending ? (
        <ListSkeleton />
      ) : clubs.isError ? (
        <ErrorState error={clubs.error} onRetry={() => void clubs.refetch()} />
      ) : list.length === 0 ? (
        <EmptyBlock title={m.admin.clubsEmpty} />
      ) : (
        <ul className="flex flex-col gap-2">
          {list.map((c) => (
            <RowLink key={c.id} href={`/${locale}/admin/clubs/${c.id}`} testId="admin-club">
              <bdi className="font-semibold">{c.name}</bdi>
              <StatusBadge domain="account" status={c.status} />
              <StatusBadge domain="verification" status={c.verificationStatus} />
              {c.subscriptionStatus ? <StatusBadge domain="subscription" status={c.subscriptionStatus} /> : null}
              <span className="ms-auto text-sm text-muted-foreground">{f(m.admin.joined, { time: fmt.date(c.createdAt, { dateStyle: 'medium' }) })}</span>
            </RowLink>
          ))}
        </ul>
      )}
      <LoadMore query={clubs} />
    </Page>
  );
}

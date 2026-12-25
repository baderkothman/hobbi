'use client';

import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery } from '@tanstack/react-query';
import { EmptyBlock, ListSkeleton, LoadMore, Page, PageHeader } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { SearchBox, useUrlFilters } from '@/features/admin/ui';
import { PersonRow } from '@/features/social/person-row';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

/** E15: people by name or username (blocked people never appear, BR-SAF-1). Searches from 2 characters. */
export default function PeopleSearch() {
  const { m } = useI18n();
  const filters = useUrlFilters();
  const q = filters.get('q') ?? '';
  const people = useInfiniteQuery({
    queryKey: apiKey('/v1/users', { query: { q } }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/users', { params: { query: { q, cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
    enabled: q.length >= 2,
  });
  const list = flattenPages(people.data?.pages);
  return (
    <Page>
      <PageHeader title={m.explore.peopleTitle} lead={m.explore.peopleLead} />
      <SearchBox value={q} onChange={(v) => filters.set({ q: v })} placeholder={m.explore.searchPeople} label={m.explore.peopleTitle} testId="people-search" />
      {q.length < 2 ? (
        <p className="text-sm text-muted-foreground">{m.explore.peopleHint}</p>
      ) : people.isPending ? (
        <ListSkeleton />
      ) : people.isError ? (
        <ErrorState error={people.error} onRetry={() => void people.refetch()} />
      ) : list.length === 0 ? (
        <EmptyBlock title={m.explore.peopleEmpty} />
      ) : (
        <ul className="flex flex-col gap-2">
          {list.map((p) => (
            <PersonRow key={p.id} person={p} testId="person-result" />
          ))}
        </ul>
      )}
      <LoadMore query={people} />
    </Page>
  );
}

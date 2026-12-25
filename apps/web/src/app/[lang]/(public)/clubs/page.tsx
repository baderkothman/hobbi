'use client';

import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { categoryName } from '@hobbi/i18n';
import { useInfiniteQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { EmptyBlock, ListSkeleton, LoadMore, Page, PageHeader, VerifiedMark } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { Checkbox } from '@/components/ui/checkbox';
import { Filters, FilterSelect, SearchBox, useUrlFilters } from '@/features/admin/ui';
import { useCategories } from '@/features/club/hooks';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

/** E05: club discovery by name, category and verification; open to visitors. Filters live in the URL. */
export default function ClubSearch() {
  const { m, locale } = useI18n();
  const filters = useUrlFilters();
  const categories = useCategories();
  const q = filters.get('q') ?? '';
  const categoryId = filters.get('category');
  const verifiedOnly = filters.get('verified') === '1';
  const query = { ...(q ? { q } : {}), ...(categoryId ? { categoryId: [categoryId] } : {}), ...(verifiedOnly ? { verifiedOnly: 'true' } : {}) };
  const clubs = useInfiniteQuery({
    queryKey: apiKey('/v1/clubs', { query }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/clubs', { params: { query: { ...query, cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
  });
  const list = flattenPages(clubs.data?.pages);
  const categoryList = categories.data?.data ?? [];
  return (
    <Page>
      <PageHeader title={m.explore.clubsTitle} lead={m.explore.clubsLead} />
      <Filters>
        <SearchBox value={q} onChange={(v) => filters.set({ q: v })} placeholder={m.explore.searchClubs} label={m.explore.searchClubs} testId="clubs-search" />
        <FilterSelect
          value={categoryId}
          options={categoryList.map((c) => ({ value: c.id, label: categoryName(locale, c.slug, c.name) }))}
          allLabel={m.explore.allCategories}
          label={m.explore.allCategories}
          onChange={(v) => filters.set({ category: v })}
        />
        <label className="flex min-h-10 items-center gap-2 text-sm">
          <Checkbox checked={verifiedOnly} onCheckedChange={(v) => filters.set({ verified: v === true ? '1' : undefined })} data-testid="clubs-verified" />
          {m.explore.verifiedOnly}
        </label>
      </Filters>
      {clubs.isPending ? (
        <ListSkeleton />
      ) : clubs.isError ? (
        <ErrorState error={clubs.error} onRetry={() => void clubs.refetch()} />
      ) : list.length === 0 ? (
        <EmptyBlock title={m.explore.clubsEmpty} body={m.explore.clubsEmptyBody} />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {list.map((c) => (
            <li key={c.id}>
              <Link href={`/${locale}/clubs/${c.id}`} className="flex h-full flex-col gap-1 rounded-[var(--hb-radius-l)] border border-border bg-card p-4 hover:bg-muted/50" data-testid="club-result">
                <span className="flex items-center gap-1.5 font-semibold">
                  <bdi>{c.name}</bdi>
                  {c.verified ? <VerifiedMark /> : null}
                </span>
                {c.description ? (
                  <span className="line-clamp-2 text-sm text-muted-foreground" dir="auto">
                    {c.description}
                  </span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <LoadMore query={clubs} />
    </Page>
  );
}

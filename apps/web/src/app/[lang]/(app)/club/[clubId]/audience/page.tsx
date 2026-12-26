'use client';

import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { EmptyBlock, ListSkeleton, LoadMore, Page, PageHeader, useFormat } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { Stat } from '@/features/admin/ui';
import { useDashboard } from '@/features/club/hooks';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

const utcDay = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);

/** C17: followers (public profile fields only, newest first) and follower counts for the last 30 days. */
export default function Audience() {
  const { clubId } = useParams<{ clubId: string }>();
  const { m, locale } = useI18n();
  const fmt = useFormat();
  const params = { path: { clubId } };
  const dashboard = useDashboard(clubId);
  const range = { from: utcDay(-29), to: utcDay(0) };
  const stats = useQuery({
    queryKey: apiKey('/v1/clubs/{clubId}/analytics/followers', { ...params, query: range }),
    queryFn: () => unwrap(api().GET('/v1/clubs/{clubId}/analytics/followers', { params: { ...params, query: range } })),
    // Analytics need an active subscription (Q-07). Owners see it on the dashboard; managers can't, so they try.
    enabled: dashboard.isSuccess && (dashboard.data.subscription ? dashboard.data.subscription.status === 'active' : true),
    retry: false,
  });
  const followers = useInfiniteQuery({
    queryKey: apiKey('/v1/clubs/{clubId}/followers', params),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/clubs/{clubId}/followers', { params: { ...params, query: { cursor: pageParam, limit: 50 } } })),
    getNextPageParam: nextCursor,
  });
  const list = flattenPages(followers.data?.pages);
  return (
    <Page>
      <PageHeader title={m.clubGrow.audienceTitle} lead={m.clubGrow.audienceLead} />
      {stats.data ? (
        <div className="grid grid-cols-3 gap-3" data-testid="audience-stats">
          <Stat label={m.clubGrow.followers} value={fmt.number(stats.data.total)} testId="audience-total" />
          <Stat label={m.clubGrow.muted} value={fmt.number(stats.data.muted)} />
          <Stat label={m.clubGrow.newFollowers} value={fmt.number(stats.data.newInRange)} />
        </div>
      ) : null}
      {followers.isPending ? (
        <ListSkeleton />
      ) : followers.isError ? (
        <ErrorState error={followers.error} onRetry={() => void followers.refetch()} />
      ) : list.length === 0 ? (
        <EmptyBlock title={m.clubGrow.followersEmpty} />
      ) : (
        <ul className="flex flex-col gap-2">
          {list.map((p) => (
            <li key={p.id}>
              <Link href={`/${locale}/people/${p.id}`} className="flex items-center gap-2 rounded-[var(--hb-radius-l)] border border-border bg-card p-3 hover:bg-muted/50" data-testid="audience-follower">
                <bdi className="font-medium">{p.displayName}</bdi>
                {p.username ? <bdi className="text-sm text-muted-foreground">@{p.username}</bdi> : null}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <LoadMore query={followers} />
    </Page>
  );
}

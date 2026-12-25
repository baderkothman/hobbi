'use client';

import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { EmptyBlock, ListSkeleton, LoadMore, Page, PageHeader, VerifiedMark } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { oneOf, useUrlFilters } from '@/features/admin/ui';
import { PersonRow } from '@/features/social/person-row';
import { api, useMe } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

const TABS = ['followers', 'following', 'friends'] as const;
type Tab = (typeof TABS)[number];

/** E17: followers and following (people and clubs) of a person; friends (mutual follows) on your own profile only. */
export default function Connections() {
  const { userId } = useParams<{ userId: string }>();
  const { m, locale } = useI18n();
  const me = useMe();
  const own = me.data?.id === userId;
  const filters = useUrlFilters();
  const tabs: readonly Tab[] = own ? TABS : ['followers', 'following'];
  const tab = oneOf(tabs, filters.get('tab')) ?? 'followers';
  // Following lists people or clubs, one at a time (`type`, people by default).
  const followType = filters.get('type') === 'club' ? 'club' : 'person';
  const params = { path: { userId } };
  const person = useQuery({ queryKey: apiKey('/v1/users/{userId}', params), queryFn: () => unwrap(api().GET('/v1/users/{userId}', { params })) });
  const followers = useInfiniteQuery({
    queryKey: apiKey('/v1/users/{userId}/followers', params),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/users/{userId}/followers', { params: { ...params, query: { cursor: pageParam, limit: 30 } } })),
    getNextPageParam: nextCursor,
    enabled: tab === 'followers',
  });
  const following = useInfiniteQuery({
    queryKey: apiKey('/v1/users/{userId}/following', { ...params, query: { type: followType } }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      unwrap(api().GET('/v1/users/{userId}/following', { params: { ...params, query: { type: followType, cursor: pageParam, limit: 30 } } })),
    getNextPageParam: nextCursor,
    enabled: tab === 'following',
  });
  const friends = useInfiniteQuery({
    queryKey: apiKey('/v1/me/friends'),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/me/friends', { params: { query: { cursor: pageParam, limit: 30 } } })),
    getNextPageParam: nextCursor,
    enabled: tab === 'friends' && own,
  });
  const active = tab === 'followers' ? followers : tab === 'following' ? following : friends;
  const labels: Record<Tab, string> = { followers: m.explore.followers, following: m.explore.following, friends: m.explore.friends };

  return (
    <Page>
      <PageHeader title={person.data ? <bdi>{person.data.displayName}</bdi> : m.explore.connections} lead={m.explore.connections} backHref={`/${locale}/${own ? 'me' : `people/${userId}`}`} />
      <Tabs value={tab} onValueChange={(v) => filters.set({ tab: v, type: undefined })}>
        <TabsList>
          {tabs.map((t) => (
            <TabsTrigger key={t} value={t} className="min-h-10 px-4" data-testid={`connections-${t}`}>
              {labels[t]}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {tab === 'friends' ? <p className="text-sm text-muted-foreground">{m.explore.friendsLead}</p> : null}
      {tab === 'following' ? (
        <div className="flex gap-2" role="group" aria-label={m.explore.following}>
          {(['person', 'club'] as const).map((t) => (
            <Button key={t} size="sm" variant={followType === t ? 'default' : 'secondary'} aria-pressed={followType === t} onClick={() => filters.set({ type: t === 'club' ? 'club' : undefined })} data-testid={`following-${t}`}>
              {t === 'club' ? m.explore.clubsTitle : m.explore.peopleTitle}
            </Button>
          ))}
        </div>
      ) : null}
      {active.isPending ? (
        <ListSkeleton />
      ) : active.isError ? (
        <ErrorState error={active.error} onRetry={() => void active.refetch()} />
      ) : tab === 'following' ? (
        <FollowingList pages={following.data?.pages} />
      ) : (
        (() => {
          const list = flattenPages((tab === 'followers' ? followers : friends).data?.pages);
          return list.length === 0 ? (
            <EmptyBlock title={m.explore.connectionsEmpty} />
          ) : (
            <ul className="flex flex-col gap-2">
              {list.map((p) => (
                <PersonRow key={p.id} person={p} testId="connection" />
              ))}
            </ul>
          );
        })()
      )}
      <LoadMore query={active} />
    </Page>
  );
}

function FollowingList({ pages }: { pages: Parameters<typeof flattenPages>[0] | undefined }) {
  const { m, locale } = useI18n();
  type Item = { type: 'person' | 'club'; person?: Parameters<typeof PersonRow>[0]['person'] | null; club?: { id: string; name: string; verified: boolean } | null };
  const list = flattenPages(pages) as Item[];
  if (list.length === 0) return <EmptyBlock title={m.explore.connectionsEmpty} />;
  return (
    <ul className="flex flex-col gap-2">
      {list.map((item) =>
        item.type === 'person' && item.person ? (
          <PersonRow key={`p-${item.person.id}`} person={item.person} testId="connection" />
        ) : item.club ? (
          <li key={`c-${item.club.id}`}>
            <Link href={`/${locale}/clubs/${item.club.id}`} className="flex items-center gap-2 rounded-[var(--hb-radius-l)] border border-border bg-card p-3 hover:bg-muted/50" data-testid="connection">
              <bdi className="font-medium">{item.club.name}</bdi>
              {item.club.verified ? <VerifiedMark /> : null}
              <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs">{m.explore.club}</span>
            </Link>
          </li>
        ) : null,
      )}
    </ul>
  );
}

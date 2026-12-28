'use client';

import { ApiError, apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BellOffIcon, CheckIcon, GlobeIcon, MailIcon, MessageCircleIcon } from 'lucide-react';
import Link from 'next/link';
import { useParams, usePathname, useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { ActivityCard, ConfirmButton, EmptyBlock, ListSkeleton, LoadMore, Page, VerifiedMark } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { ClubReviews } from '@/features/reviews/club-reviews';
import { AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Button, buttonVariants } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Composer } from '@/features/community/composer';
import { PostCard } from '@/features/community/post-card';
import { useOpenConversation } from '@/features/messaging/use-open-conversation';
import { ReportButton } from '@/features/safety/report-dialog';
import { api, useMe } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

const TABS = ['about', 'activities', 'posts', 'reviews'] as const;
type Tab = (typeof TABS)[number];

/**
 * E06 (also the public P03 view). Explorers follow, mute, and join or request to join depending on
 * `membershipMode` (BR-COM-6); the relation comes from `explorer` on the club (G-07). Club and admin
 * accounts never follow or join (no controls). Posts follow the API's visibility rules.
 */
export function ClubView() {
  const { clubId } = useParams<{ clubId: string }>();
  const { m, locale, errorMessage } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const requested = useSearchParams().get('tab');
  const tab: Tab = TABS.find((t) => t === requested) ?? 'about';
  const me = useMe();
  const queryClient = useQueryClient();
  const params = { path: { clubId } };
  const club = useQuery({ queryKey: apiKey('/v1/clubs/{clubId}', params), queryFn: () => unwrap(api().GET('/v1/clubs/{clubId}', { params })) });
  const explorer = club.data?.explorer ?? null;
  const isExplorer = me.data?.accountType === 'explorer';
  const signedOut = me.isError || (!me.isPending && !me.data);

  const refresh = () => Promise.all([queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}', params) }), queryClient.invalidateQueries({ queryKey: apiKey('/v1/feed') })]);
  const onError = (e: unknown) => toast.error(errorMessage(e));
  const follow = useMutation({ mutationFn: () => unwrap(api().PUT('/v1/clubs/{clubId}/follow', { params })), onSuccess: refresh, onError });
  const unfollow = useMutation({ mutationFn: () => unwrap(api().DELETE('/v1/clubs/{clubId}/follow', { params })), onSuccess: refresh, onError });
  const mute = useMutation({ mutationFn: (muted: boolean) => unwrap(api().PATCH('/v1/clubs/{clubId}/follow', { params, body: { muted } })), onSuccess: refresh, onError });
  const join = useMutation({
    mutationFn: () => unwrap(api().POST('/v1/clubs/{clubId}/membership-requests', { params })),
    onSuccess: async (r) => {
      toast.success(r.status === 'active' ? m.clubProfile.joined : m.clubProfile.requested);
      await refresh();
    },
    onError,
  });
  const withdraw = useMutation({
    mutationFn: (requestId: string) => unwrap(api().DELETE('/v1/membership-requests/{requestId}', { params: { path: { requestId } } })),
    onSuccess: refresh,
    onError,
  });
  const leave = useMutation({
    mutationFn: () => unwrap(api().DELETE('/v1/clubs/{clubId}/members/{userId}', { params: { path: { clubId, userId: me.data!.id } } })),
    onSuccess: refresh,
    onError,
  });

  const open = useOpenConversation();
  const activities = useInfiniteQuery({
    queryKey: apiKey('/v1/activities', { query: { clubId } }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/activities', { params: { query: { clubId, cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
    enabled: tab === 'activities',
  });
  const posts = useInfiniteQuery({
    queryKey: apiKey('/v1/clubs/{clubId}/posts', params),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/clubs/{clubId}/posts', { params: { ...params, query: { cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
    enabled: tab === 'posts',
  });

  if (club.isPending)
    return (
      <Page>
        <ListSkeleton rows={3} />
      </Page>
    );
  if (club.isError)
    return (
      <Page>
        {club.error instanceof ApiError && club.error.failure.kind === 'not_found' ? <EmptyBlock title={m.activity.unavailable} /> : <ErrorState error={club.error} onRetry={() => void club.refetch()} />}
      </Page>
    );
  const c = club.data;
  const membership = explorer?.membership ?? null;
  const memberActive = membership?.status === 'active';

  const actions = () => {
    if (signedOut)
      return (
        <Link href={`/${locale}/sign-in?next=${encodeURIComponent(pathname)}`} className={buttonVariants()}>
          {m.clubProfile.signInToFollow}
        </Link>
      );
    if (!isExplorer) return <p className="text-sm text-muted-foreground" data-testid="clubs-cant-follow">{m.clubProfile.clubsCantFollow}</p>;
    return (
      <div className="flex flex-wrap items-center gap-2" data-testid="club-actions">
        {explorer?.following ? (
          <>
            <Button variant="secondary" onClick={() => unfollow.mutate()} disabled={unfollow.isPending} data-testid="club-unfollow">
              <CheckIcon data-icon="inline-start" aria-hidden />
              {m.clubProfile.following}
            </Button>
            <Button variant="ghost" onClick={() => mute.mutate(!explorer.muted)} disabled={mute.isPending} aria-pressed={explorer.muted} data-testid="club-mute">
              <BellOffIcon data-icon="inline-start" aria-hidden />
              {explorer.muted ? m.clubProfile.unmute : m.clubProfile.mute}
            </Button>
          </>
        ) : (
          <Button onClick={() => follow.mutate()} disabled={follow.isPending} data-testid="club-follow">
            {m.clubProfile.follow}
          </Button>
        )}
        {memberActive ? (
          <ConfirmButton
            trigger={
              <AlertDialogTrigger asChild>
                <Button variant="ghost" data-testid="club-leave">
                  {m.clubProfile.member} · {m.clubProfile.leave}
                </Button>
              </AlertDialogTrigger>
            }
            title={m.clubProfile.leaveTitle}
            body={m.clubProfile.leaveBody}
            confirmLabel={m.clubProfile.leave}
            onConfirm={() => leave.mutate()}
          />
        ) : membership?.status === 'pending' ? (
          <Button variant="secondary" onClick={() => withdraw.mutate(membership.id)} disabled={withdraw.isPending} data-testid="club-withdraw">
            {m.clubProfile.pending} · {m.clubProfile.withdraw}
          </Button>
        ) : (
          <Button variant="secondary" onClick={() => join.mutate()} disabled={join.isPending} data-testid="club-join">
            {c.membershipMode === 'approval' ? m.clubProfile.requestJoin : m.clubProfile.join}
          </Button>
        )}
        <Button variant="ghost" onClick={() => open.mutate({ clubId })} disabled={open.isPending} data-testid="club-message">
          <MessageCircleIcon data-icon="inline-start" aria-hidden />
          {m.clubProfile.message}
        </Button>
        <ReportButton targetType="club" targetId={clubId} testId="club-report" />
        {explorer?.muted ? <span className="text-sm text-muted-foreground">{m.clubProfile.muted}</span> : null}
      </div>
    );
  };

  return (
    <Page wide>
      <section className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-semibold md:text-3xl" data-testid="club-name">
            <bdi>{c.name}</bdi>
          </h1>
          {c.verified ? <VerifiedMark explain /> : null}
        </div>
        {actions()}
      </section>
      <Tabs value={tab} onValueChange={(v) => router.replace(`${pathname}?tab=${v}`, { scroll: false })}>
        <TabsList>
          {TABS.map((t) => (
            <TabsTrigger key={t} value={t} className="min-h-10 px-4">
              {m.clubProfile.tabs[t]}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {tab === 'about' ? (
        <section className="flex max-w-[65ch] flex-col gap-3">
          {c.description ? (
            <p className="whitespace-pre-line" dir="auto">
              {c.description}
            </p>
          ) : null}
          {c.contactEmail ? (
            <a href={`mailto:${c.contactEmail}`} className="inline-flex items-center gap-2 text-accent-text" dir="ltr">
              <MailIcon className="size-4" aria-hidden />
              {c.contactEmail}
            </a>
          ) : null}
          {c.website ? (
            <a href={c.website} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-accent-text" dir="ltr">
              <GlobeIcon className="size-4" aria-hidden />
              {c.website}
            </a>
          ) : null}
        </section>
      ) : tab === 'activities' ? (
        activities.isPending ? (
          <ListSkeleton />
        ) : flattenPages(activities.data?.pages).length === 0 ? (
          <EmptyBlock title={m.clubProfile.noActivities} />
        ) : (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {flattenPages(activities.data?.pages).map((a) => (
              <ActivityCard key={a.id} activity={a} href={`/${locale}/activities/${a.id}`} />
            ))}
          </div>
        )
      ) : tab === 'reviews' ? (
        <ClubReviews clubId={c.id} />
      ) : (
        <section className="flex flex-col gap-3">
          {isExplorer && memberActive ? (
            <div>
              <Composer community={{ id: c.id, name: c.name }} />
            </div>
          ) : null}
          {posts.isPending ? (
            <ListSkeleton />
          ) : posts.isError ? (
            <ErrorState error={posts.error} onRetry={() => void posts.refetch()} />
          ) : flattenPages(posts.data?.pages).length === 0 ? (
            <EmptyBlock title={m.clubProfile.noPosts} />
          ) : (
            flattenPages(posts.data?.pages).map((p) => <PostCard key={p.id} post={p} />)
          )}
          <LoadMore query={posts} />
        </section>
      )}
    </Page>
  );
}

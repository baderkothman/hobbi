'use client';

import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { CategoryChip, EmptyBlock, ListSkeleton, LoadMore, Page, PageHeader, QueryView, useFormat } from '@/components/kit';
import { buttonVariants } from '@/components/ui/button';
import { PostCard } from '@/features/community/post-card';
import { PersonAvatar } from '@/features/social/person-row';
import { api, useMe } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

/**
 * E22: your own profile as others see it (name, username, bio, counts), plus your interests and
 * posts, with the way to edit, connections, reviews and interests. A pending or rejected avatar is
 * visible to you only (BR-MED-3).
 */
export default function MyProfile() {
  const { m, f, locale } = useI18n();
  const fmt = useFormat();
  const me = useMe();
  const id = me.data?.id ?? '';
  const params = { path: { userId: id } };
  const profile = useQuery({ queryKey: apiKey('/v1/users/{userId}', params), queryFn: () => unwrap(api().GET('/v1/users/{userId}', { params })), enabled: !!id });
  const posts = useInfiniteQuery({
    queryKey: apiKey('/v1/users/{userId}/posts', params),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/users/{userId}/posts', { params: { ...params, query: { cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
    enabled: !!id,
  });
  const list = flattenPages(posts.data?.pages);
  const base = `/${locale}/me`;
  return (
    <Page>
      <QueryView query={me}>
        {(u) => (
          <>
            <div className="flex items-center gap-4">
              <PersonAvatar person={u} className="size-16" />
              <div className="min-w-0 flex-1">
                <PageHeader
                  title={<bdi data-testid="me-name">{u.displayName}</bdi>}
                  lead={
                    <>
                      {u.username ? <bdi>@{u.username} · </bdi> : null}
                      {u.city ? <bdi>{u.city} · </bdi> : null}
                      {f(m.explore.joined, { time: fmt.date(u.createdAt, { month: 'long', year: 'numeric' }) })}
                    </>
                  }
                  actions={
                    <Link href={`${base}/edit`} className={buttonVariants({ variant: 'secondary' })} data-testid="me-edit">
                      {m.explore.editProfile}
                    </Link>
                  }
                />
              </div>
            </div>
            {u.bio ? (
              <p className="max-w-[65ch] whitespace-pre-line" dir="auto" data-testid="me-bio">
                {u.bio}
              </p>
            ) : null}
            <nav className="flex flex-wrap gap-x-4 gap-y-2 text-sm font-medium">
              <Link href={`/${locale}/people/${u.id}/connections?tab=followers`} className="underline-offset-4 hover:underline" data-testid="me-followers">
                {profile.data ? f(m.person.followers, { n: fmt.number(profile.data.followerCount) }) : m.explore.followers}
              </Link>
              <Link href={`/${locale}/people/${u.id}/connections?tab=following`} className="underline-offset-4 hover:underline">
                {profile.data ? f(m.person.following, { n: fmt.number(profile.data.followingCount) }) : m.explore.following}
              </Link>
              <Link href={`/${locale}/people/${u.id}/connections?tab=friends`} className="underline-offset-4 hover:underline" data-testid="me-friends">
                {m.explore.friends}
              </Link>
              <Link href={`${base}/reviews`} className="underline-offset-4 hover:underline" data-testid="me-reviews">
                {m.explore.myReviews}
              </Link>
            </nav>
            <section className="flex flex-col gap-2" data-testid="me-interests">
              <div className="flex items-center gap-3">
                <h2 className="font-semibold">{m.explore.interests}</h2>
                <Link href={`/${locale}/onboarding/interests?next=${encodeURIComponent(base)}`} className="text-sm font-medium underline-offset-4 hover:underline" data-testid="me-edit-interests">
                  {m.explore.editInterests}
                </Link>
              </div>
              {u.interests.length === 0 ? (
                <p className="text-sm text-muted-foreground">{m.explore.noInterests}</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {u.interests.map((c) => (
                    <CategoryChip key={c.id} category={c} />
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </QueryView>
      <section className="flex flex-col gap-3">
        <h2 className="font-semibold">{m.explore.myPosts}</h2>
        {posts.isPending ? (
          <ListSkeleton rows={2} />
        ) : list.length === 0 ? (
          <EmptyBlock title={m.explore.postsEmpty} />
        ) : (
          <div className="flex flex-col gap-3">
            {list.map((p) => (
              <PostCard key={p.id} post={p} />
            ))}
          </div>
        )}
        <LoadMore query={posts} />
      </section>
    </Page>
  );
}

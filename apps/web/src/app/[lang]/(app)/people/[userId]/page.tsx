'use client';

import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BanIcon, CheckIcon, MessageCircleIcon } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ConfirmButton, EmptyBlock, LoadMore, Page, PageHeader, QueryView, useFormat } from '@/components/kit';
import { PostCard } from '@/features/community/post-card';
import { AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { useOpenConversation } from '@/features/messaging/use-open-conversation';
import { ReportButton } from '@/features/safety/report-dialog';
import { api, useMe } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

/**
 * E16: name, bio, counts, follow, message, block and report. Counts open connections (E17); their posts (only those visible to you) follow.
 * Club accounts never follow or block people, but can report them. A blocked person answers 404
 * (BR-SAF-1), so after blocking the page moves to E26 instead of refetching.
 */
export default function Person() {
  const { userId } = useParams<{ userId: string }>();
  const { m, f, locale, errorMessage } = useI18n();
  const router = useRouter();
  const fmt = useFormat();
  const me = useMe();
  const queryClient = useQueryClient();
  const params = { path: { userId } };
  const person = useQuery({ queryKey: apiKey('/v1/users/{userId}', params), queryFn: () => unwrap(api().GET('/v1/users/{userId}', { params })) });
  const refresh = () => queryClient.invalidateQueries({ queryKey: apiKey('/v1/users/{userId}', params) });
  const follow = useMutation({ mutationFn: () => unwrap(api().PUT('/v1/users/{userId}/follow', { params })), onSuccess: refresh, onError: (e) => toast.error(errorMessage(e)) });
  const unfollow = useMutation({ mutationFn: () => unwrap(api().DELETE('/v1/users/{userId}/follow', { params })), onSuccess: refresh, onError: (e) => toast.error(errorMessage(e)) });
  const block = useMutation({
    mutationFn: () => unwrap(api().PUT('/v1/users/{userId}/block', { params })),
    onSuccess: async () => {
      toast.success(f(m.safety.blocked, { name: person.data?.displayName ?? '' }));
      queryClient.removeQueries({ queryKey: apiKey('/v1/users/{userId}', params) });
      await queryClient.invalidateQueries({ queryKey: apiKey('/v1/me/blocks') });
      router.push(`/${locale}/settings/blocked`);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const open = useOpenConversation();
  const posts = useInfiniteQuery({
    queryKey: apiKey('/v1/users/{userId}/posts', params),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/users/{userId}/posts', { params: { ...params, query: { cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
    enabled: person.isSuccess,
  });
  const postList = flattenPages(posts.data?.pages);
  const isExplorer = me.data?.accountType === 'explorer';
  return (
    <Page>
      <QueryView query={person}>
        {(p) => (
          <>
            <PageHeader
              title={<bdi>{p.displayName}</bdi>}
              lead={
                <>
                  <Link href={`/${locale}/people/${userId}/connections?tab=followers`} className="underline-offset-4 hover:underline" data-testid="person-followers">
                    {f(m.person.followers, { n: fmt.number(p.followerCount) })}
                  </Link>
                  {' · '}
                  <Link href={`/${locale}/people/${userId}/connections?tab=following`} className="underline-offset-4 hover:underline">
                    {f(m.person.following, { n: fmt.number(p.followingCount) })}
                  </Link>
                  {p.viewer.followsYou ? ` · ${m.person.followsYou}` : ''}
                </>
              }
            />
            {p.bio ? (
              <p className="max-w-[65ch] whitespace-pre-line" dir="auto">
                {p.bio}
              </p>
            ) : null}
            {isExplorer && !p.viewer.self ? (
              <div className="flex flex-wrap gap-2">
                {p.viewer.following ? (
                  <Button variant="secondary" onClick={() => unfollow.mutate()} disabled={unfollow.isPending} data-testid="person-unfollow">
                    <CheckIcon data-icon="inline-start" aria-hidden />
                    {m.person.unfollow}
                  </Button>
                ) : (
                  <Button onClick={() => follow.mutate()} disabled={follow.isPending} data-testid="person-follow">
                    {m.person.follow}
                  </Button>
                )}
                <Button variant="secondary" onClick={() => open.mutate({ userId })} disabled={open.isPending} data-testid="person-message">
                  <MessageCircleIcon data-icon="inline-start" aria-hidden />
                  {m.person.message}
                </Button>
              </div>
            ) : null}
            {!p.viewer.self && me.data ? (
              <div className="flex flex-wrap gap-2">
                <ReportButton targetType="user" targetId={userId} testId="person-report" />
                {isExplorer ? (
                  <ConfirmButton
                    trigger={
                      <AlertDialogTrigger asChild>
                        <Button variant="ghost" className="text-destructive" data-testid="person-block">
                          <BanIcon data-icon="inline-start" aria-hidden />
                          {m.safety.block}
                        </Button>
                      </AlertDialogTrigger>
                    }
                    title={f(m.safety.blockTitle, { name: p.displayName })}
                    body={m.safety.blockBody}
                    confirmLabel={m.safety.block}
                    pending={block.isPending}
                    onConfirm={() => block.mutate()}
                  />
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </QueryView>
      {person.isSuccess ? (
        <section className="flex flex-col gap-3" aria-label={m.person.posts}>
          <h2 className="text-lg font-semibold">{m.person.posts}</h2>
          {posts.isSuccess && postList.length === 0 ? (
            <EmptyBlock title={m.person.noPosts} />
          ) : (
            postList.map((p) => <PostCard key={p.id} post={p} />)
          )}
          <LoadMore query={posts} />
        </section>
      ) : null}
    </Page>
  );
}

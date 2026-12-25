'use client';

import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery } from '@tanstack/react-query';
import { EmptyBlock, ListSkeleton, LoadMore, Page, PageHeader } from '@/components/kit';
import { ErrorState } from '@/components/states';
import Link from 'next/link';
import { Composer } from '@/features/community/composer';
import { StoriesRail } from '@/features/community/stories';
import { PostCard } from '@/features/community/post-card';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

/** E11: newest first from people and clubs you follow (not muted) and your communities. With the stories rail (E14). */
export default function CommunityFeed() {
  const { m, locale } = useI18n();
  const feed = useInfiniteQuery({
    queryKey: apiKey('/v1/feed'),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/feed', { params: { query: { cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
  });
  const posts = flattenPages(feed.data?.pages);
  return (
    <Page>
      <PageHeader
        title={m.community.title}
        actions={
          <div className="flex items-center gap-3">
            <Link href={`/${locale}/people`} className="text-sm font-medium underline-offset-4 hover:underline" data-testid="find-people">
              {m.explore.findPeople}
            </Link>
            <Composer />
          </div>
        }
      />
      <StoriesRail />
      {feed.isPending ? (
        <ListSkeleton />
      ) : feed.isError ? (
        <ErrorState error={feed.error} onRetry={() => void feed.refetch()} />
      ) : posts.length === 0 ? (
        <EmptyBlock title={m.community.feedEmpty} body={m.community.feedEmptyBody} />
      ) : (
        <div className="flex flex-col gap-3">
          {posts.map((p) => (
            <PostCard key={p.id} post={p} />
          ))}
        </div>
      )}
      <LoadMore query={feed} />
    </Page>
  );
}

'use client';

import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery } from '@tanstack/react-query';
import { EmptyBlock, ListSkeleton, LoadMore, Page, PageHeader } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { Composer } from '@/features/community/composer';
import { PostCard } from '@/features/community/post-card';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

/** E11: newest first from people and clubs you follow (not muted) and your communities. No stories rail yet (E14). */
export default function CommunityFeed() {
  const { m } = useI18n();
  const feed = useInfiniteQuery({
    queryKey: apiKey('/v1/feed'),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/feed', { params: { query: { cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
  });
  const posts = flattenPages(feed.data?.pages);
  return (
    <Page>
      <PageHeader title={m.community.title} actions={<Composer />} />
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

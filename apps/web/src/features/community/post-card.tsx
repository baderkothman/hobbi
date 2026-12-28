'use client';

import { apiKey, unwrap, type components } from '@hobbi/api-client';
import { useMutation, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { HeartIcon, LockIcon, MessageCircleIcon, PinIcon } from 'lucide-react';
import Link from 'next/link';
import { toast } from 'sonner';
import { cn } from 'cn';
import { VerifiedMark, useFormat } from '@/components/kit';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

type Post = components['schemas']['PostView'];
type Page = { data: Post[] };

/** Applies a change to this post wherever it is cached (feed, club posts, post detail). */
function patchPost(queryClient: ReturnType<typeof useQueryClient>, postId: string, change: (p: Post) => Post) {
  for (const path of ['/v1/feed', '/v1/clubs/{clubId}/posts'] as const)
    queryClient.setQueriesData<InfiniteData<Page>>({ queryKey: apiKey(path) }, (data) =>
      data ? { ...data, pages: data.pages.map((pg) => ({ ...pg, data: pg.data.map((p) => (p.id === postId ? change(p) : p)) })) } : data,
    );
  queryClient.setQueriesData<Post>({ queryKey: apiKey('/v1/posts/{postId}', { path: { postId } }) }, (p) => (p ? change(p) : p));
}

/** Likes are optimistic and roll back on error (E11, BR-COM-7). */
export function useLike() {
  const { errorMessage } = useI18n();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (p: Post) =>
      p.viewer.liked
        ? unwrap(api().DELETE('/v1/posts/{postId}/like', { params: { path: { postId: p.id } } }))
        : unwrap(api().PUT('/v1/posts/{postId}/like', { params: { path: { postId: p.id } } })),
    onMutate: (p) => {
      const flip = (x: Post): Post => ({ ...x, likeCount: x.likeCount + (p.viewer.liked ? -1 : 1), viewer: { ...x.viewer, liked: !p.viewer.liked } });
      patchPost(queryClient, p.id, flip);
      return { p };
    },
    onError: (e, p) => {
      patchPost(queryClient, p.id, () => p);
      toast.error(errorMessage(e));
    },
  });
}

/**
 * One post: author (or the club it was posted as), the community it lives in, text, images
 * (media in moderation is visible to its author only, BR-COM-3) and like and comment counts.
 */
export function PostCard({ post, link = true }: { post: Post; link?: boolean }) {
  const { m, f, locale } = useI18n();
  const fmt = useFormat();
  const like = useLike();
  const byClub = post.club;
  const href = `/${locale}/posts/${post.id}`;
  const pending = post.media.some((x) => x.status === 'pending_moderation');
  return (
    <article className="flex flex-col gap-3 rounded-[var(--hb-radius-l)] border border-border bg-card p-4" data-testid="post">
      <header className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
        {byClub ? (
          <Link href={`/${locale}/clubs/${byClub.id}`} className="flex items-center gap-1.5 font-semibold">
            <bdi>{byClub.name}</bdi>
            {byClub.verified ? <VerifiedMark /> : null}
          </Link>
        ) : (
          post.author ? (
            <Link href={`/${locale}/people/${post.author.id}`} className="font-semibold">
              <bdi>{post.author.displayName}</bdi>
            </Link>
          ) : null
        )}
        {post.community && post.community.id !== byClub?.id ? (
          <Link href={`/${locale}/clubs/${post.community.id}`} className="text-muted-foreground">
            {f(m.community.inCommunity, { club: post.community.name })}
          </Link>
        ) : null}
        <span className="text-muted-foreground">· {fmt.date(post.createdAt)}</span>
        {post.pinned ? (
          <span className="ms-auto inline-flex items-center gap-1 text-xs font-semibold">
            <PinIcon className="size-3.5" aria-hidden />
            {m.community.pinned}
          </span>
        ) : null}
      </header>
      {post.status === 'hidden' ? <p className="text-sm text-muted-foreground">{m.community.hidden}</p> : null}
      {post.body ? (
        <p className="whitespace-pre-line" dir="auto">
          {post.body}
        </p>
      ) : null}
      {post.media.length ? (
        <div className="grid grid-cols-2 gap-2">
          {post.media.map((x) =>
            x.url ? (
              // eslint-disable-next-line @next/next/no-img-element -- signed, expiring URLs
              <img key={x.mediaId} src={x.url} alt="" loading="lazy" decoding="async" className={cn('aspect-square w-full rounded-[var(--hb-radius-m)] object-cover', x.status === 'pending_moderation' && 'opacity-60')} />
            ) : null,
          )}
        </div>
      ) : null}
      {pending ? (
        <p className="flex items-center gap-1.5 text-sm" data-testid="media-in-review">
          <LockIcon className="size-4" aria-hidden />
          {m.community.inReview}
        </p>
      ) : null}
      <footer className="flex items-center gap-4 text-sm">
        <button
          type="button"
          onClick={() => like.mutate(post)}
          aria-pressed={post.viewer.liked}
          aria-label={`${m.community.like}, ${f(m.community.likes, { n: fmt.number(post.likeCount) })}`}
          className="inline-flex min-h-11 items-center gap-1.5"
          data-testid="post-like"
        >
          <HeartIcon className={cn('size-5', post.viewer.liked && 'fill-coral text-coral-ink')} aria-hidden />
          <span data-testid="post-like-count">{f(m.community.likes, { n: fmt.number(post.likeCount) })}</span>
        </button>
        {link ? (
          <Link href={href} className="inline-flex min-h-11 items-center gap-1.5" data-testid="post-open">
            <MessageCircleIcon className="size-5" aria-hidden />
            {f(m.community.comments, { n: fmt.number(post.commentCount) })}
          </Link>
        ) : (
          <span className="inline-flex items-center gap-1.5">
            <MessageCircleIcon className="size-5" aria-hidden />
            {f(m.community.comments, { n: fmt.number(post.commentCount) })}
          </span>
        )}
      </footer>
    </article>
  );
}

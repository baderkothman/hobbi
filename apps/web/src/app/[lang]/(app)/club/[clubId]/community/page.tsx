'use client';

import { apiKey, flattenPages, nextCursor, unwrap, type components, type MediaView } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmButton, EmptyBlock, ListSkeleton, LoadMore, MediaUpload, Page, PageHeader, useFormat } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useClub } from '@/features/club/hooks';
import { Composer } from '@/features/community/composer';
import { PostCard } from '@/features/community/post-card';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

type Post = components['schemas']['PostView'];

/**
 * C15: the community's posts for its moderators: post as the club, pin (at most 3, Q-42), hide and
 * show again (Q-44); and the club's stories (24 hours), published as the club and deletable.
 */
export default function ClubCommunity() {
  const { clubId } = useParams<{ clubId: string }>();
  const { m, errorMessage } = useI18n();
  const queryClient = useQueryClient();
  const club = useClub(clubId);
  const params = { path: { clubId } };
  const posts = useInfiniteQuery({
    queryKey: apiKey('/v1/clubs/{clubId}/posts', params),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/clubs/{clubId}/posts', { params: { ...params, query: { cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/posts') });
  const act = useMutation({
    mutationFn: ({ post, action }: { post: Post; action: 'pin' | 'unpin' | 'hide' | 'unhide' }) => {
      const p = { params: { path: { postId: post.id } } };
      if (action === 'pin') return unwrap(api().POST('/v1/posts/{postId}/pin', p));
      if (action === 'unpin') return unwrap(api().POST('/v1/posts/{postId}/unpin', p));
      if (action === 'hide') return unwrap(api().POST('/v1/posts/{postId}/hide', p));
      return unwrap(api().POST('/v1/posts/{postId}/unhide', p));
    },
    onSuccess: refresh,
    onError: (e) => toast.error(errorMessage(e)),
  });
  const list = flattenPages(posts.data?.pages);
  const pinnedCount = list.filter((p) => p.pinned).length;

  return (
    <Page>
      <PageHeader title={m.clubGrow.communityTitle} lead={m.clubGrow.communityLead} actions={club.data ? <Composer community={{ id: clubId, name: club.data.name }} actAs /> : null} />
      <ClubStories clubId={clubId} />
      {posts.isPending ? (
        <ListSkeleton />
      ) : posts.isError ? (
        <ErrorState error={posts.error} onRetry={() => void posts.refetch()} />
      ) : list.length === 0 ? (
        <EmptyBlock title={m.clubGrow.postsEmpty} body={m.clubGrow.postsEmptyBody} />
      ) : (
        <ul className="flex flex-col gap-4">
          {list.map((p) => (
            <li key={p.id} className="flex flex-col gap-2" data-testid="club-post" data-status={p.status}>
              <div className="flex flex-wrap items-center gap-2">
                {p.pinned ? <span className="rounded-full bg-muted px-2.5 py-0.5 text-sm font-medium">{m.clubGrow.pinned}</span> : null}
                {p.status === 'hidden' ? <span className="rounded-full bg-coral-soft px-2.5 py-0.5 text-sm font-medium text-coral-ink">{m.clubGrow.hidden}</span> : null}
                <span className="flex-1" />
                {p.status === 'active' ? (
                  <>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={act.isPending || (!p.pinned && pinnedCount >= 3)}
                      title={!p.pinned && pinnedCount >= 3 ? m.clubGrow.pinLimit : undefined}
                      onClick={() => act.mutate({ post: p, action: p.pinned ? 'unpin' : 'pin' })}
                      data-testid="club-post-pin"
                    >
                      {p.pinned ? m.clubGrow.unpin : m.clubGrow.pin}
                    </Button>
                    <ConfirmButton
                      trigger={
                        <AlertDialogTrigger asChild>
                          <Button size="sm" variant="ghost" data-testid="club-post-hide">
                            {m.clubGrow.hide}
                          </Button>
                        </AlertDialogTrigger>
                      }
                      title={m.clubGrow.hideTitle}
                      body={m.clubGrow.hideBody}
                      confirmLabel={m.clubGrow.hide}
                      pending={act.isPending}
                      onConfirm={() => act.mutate({ post: p, action: 'hide' })}
                    />
                  </>
                ) : p.status === 'hidden' ? (
                  <Button size="sm" variant="secondary" disabled={act.isPending} onClick={() => act.mutate({ post: p, action: 'unhide' })} data-testid="club-post-unhide">
                    {m.clubGrow.unhide}
                  </Button>
                ) : null}
              </div>
              <PostCard post={p} />
            </li>
          ))}
        </ul>
      )}
      <LoadMore query={posts} />
    </Page>
  );
}

/** The club's live stories come from the story feed (which includes the caller's own), filtered to this club. */
function ClubStories({ clubId }: { clubId: string }) {
  const { m, f, errorMessage } = useI18n();
  const fmt = useFormat();
  const queryClient = useQueryClient();
  const [media, setMedia] = useState<MediaView | null>(null);
  const [caption, setCaption] = useState('');
  const [uploadKey, setUploadKey] = useState(0);
  const stories = useInfiniteQuery({
    queryKey: apiKey('/v1/stories'),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/stories', { params: { query: { cursor: pageParam, limit: 50 } } })),
    getNextPageParam: nextCursor,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: apiKey('/v1/stories') });
  const publish = useMutation({
    mutationFn: () => unwrap(api().POST('/v1/stories', { body: { mediaId: media!.id, actingClubId: clubId, ...(caption.trim() ? { caption: caption.trim() } : {}) } })),
    onSuccess: async () => {
      setMedia(null);
      setCaption('');
      setUploadKey((k) => k + 1);
      toast.success(m.clubGrow.storyPublished);
      await refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (storyId: string) => unwrap(api().DELETE('/v1/stories/{storyId}', { params: { path: { storyId } } })),
    onSuccess: async () => {
      toast.success(m.clubGrow.storyDeleted);
      await refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const mine = flattenPages(stories.data?.pages).filter((s) => s.club?.id === clubId);
  return (
    <section className="flex flex-col gap-3 rounded-[var(--hb-radius-l)] border border-border bg-card p-4" data-testid="club-stories">
      <h2 className="font-semibold">{m.clubGrow.stories}</h2>
      <p className="text-sm text-muted-foreground">{m.clubGrow.storiesLead}</p>
      {mine.length === 0 ? (
        <p className="text-sm text-muted-foreground">{m.clubGrow.storiesEmpty}</p>
      ) : (
        <ul className="flex gap-3 overflow-x-auto pb-1">
          {mine.map((s) => (
            <li key={s.id} className="flex w-32 shrink-0 flex-col gap-1" data-testid="club-story">
              {s.media.url ? (
                // eslint-disable-next-line @next/next/no-img-element -- signed, expiring URLs
                <img src={s.media.url} alt={s.caption ?? ''} loading="lazy" decoding="async" className="aspect-[9/16] w-full rounded-[var(--hb-radius-m)] object-cover" />
              ) : (
                <div className="aspect-[9/16] w-full rounded-[var(--hb-radius-m)] bg-muted" />
              )}
              {s.caption ? (
                <span className="line-clamp-2 text-xs" dir="auto">
                  {s.caption}
                </span>
              ) : null}
              <span className="text-xs text-muted-foreground">{f(m.clubGrow.expiresAt, { time: fmt.date(s.expiresAt, { timeStyle: 'short' }) })}</span>
              <ConfirmButton
                trigger={
                  <AlertDialogTrigger asChild>
                    <Button size="sm" variant="ghost" data-testid="club-story-delete">
                      {m.clubGrow.deleteStory}
                    </Button>
                  </AlertDialogTrigger>
                }
                title={m.clubGrow.deleteStoryTitle}
                body={m.clubGrow.deleteStoryBody}
                confirmLabel={m.clubGrow.deleteStory}
                pending={remove.isPending}
                onConfirm={() => remove.mutate(s.id)}
              />
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-col gap-3">
        <MediaUpload key={uploadKey} purpose="story" clubId={clubId} label={m.clubGrow.storyPhoto} onUploaded={setMedia} testId="club-story-upload" />
        <Field>
          <FieldLabel htmlFor="story-caption">{m.clubGrow.storyCaption}</FieldLabel>
          <Input id="story-caption" value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={200} dir="auto" />
        </Field>
        <Button className="self-start" disabled={!media || publish.isPending} onClick={() => publish.mutate()} data-testid="club-story-publish">
          {m.clubGrow.publishStory}
        </Button>
      </div>
    </section>
  );
}

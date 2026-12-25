'use client';

import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { ConfirmButton, ListSkeleton, LoadMore, Page, PageHeader, QueryView, useFormat } from '@/components/kit';
import { AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { PostCard } from '@/features/community/post-card';
import { ReportButton } from '@/features/safety/report-dialog';
import { api, useMe } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

/** E12: the post, oldest-first comments, adding one, and deleting what `viewer` allows. */
export default function PostDetail() {
  const { postId } = useParams<{ postId: string }>();
  const { m, locale, errorMessage } = useI18n();
  const fmt = useFormat();
  const router = useRouter();
  const me = useMe();
  const queryClient = useQueryClient();
  const params = { path: { postId } };
  const post = useQuery({ queryKey: apiKey('/v1/posts/{postId}', params), queryFn: () => unwrap(api().GET('/v1/posts/{postId}', { params })) });
  const comments = useInfiniteQuery({
    queryKey: apiKey('/v1/posts/{postId}/comments', params),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/posts/{postId}/comments', { params: { ...params, query: { cursor: pageParam, limit: 50 } } })),
    getNextPageParam: nextCursor,
  });
  const [body, setBody] = useState('');
  // Comment counts also show in the feed and on club pages.
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/posts/{postId}/comments', params) }),
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/posts/{postId}', params) }),
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/feed') }),
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/posts') }),
    ]);
  const add = useMutation({
    mutationFn: () => unwrap(api().POST('/v1/posts/{postId}/comments', { params, body: { body: body.trim() } })),
    onSuccess: async () => {
      setBody('');
      await refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const removeComment = useMutation({
    mutationFn: (commentId: string) => unwrap(api().DELETE('/v1/comments/{commentId}', { params: { path: { commentId } } })),
    onSuccess: refresh,
    onError: (e) => toast.error(errorMessage(e)),
  });
  const removePost = useMutation({
    mutationFn: () => unwrap(api().DELETE('/v1/posts/{postId}', { params })),
    onSuccess: async () => {
      toast.success(m.community.deleted);
      await queryClient.invalidateQueries({ queryKey: apiKey('/v1/feed') });
      router.push(`/${locale}/community`);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (body.trim()) add.mutate();
  };
  const list = flattenPages(comments.data?.pages);

  return (
    <Page>
      <PageHeader title={m.community.comment} backHref={`/${locale}/community`} />
      <QueryView query={post}>
        {(p) => (
          <>
            <PostCard post={p} link={false} />
            {!p.viewer.canEdit ? <ReportButton targetType="post" targetId={p.id} size="sm" testId="post-report" /> : null}
            {p.viewer.canDelete ? (
              <ConfirmButton
                trigger={
                  <AlertDialogTrigger asChild>
                    <Button variant="ghost" className="self-start text-destructive">
                      {m.community.deletePost}
                    </Button>
                  </AlertDialogTrigger>
                }
                title={m.community.deletePostTitle}
                body={m.community.deletePostBody}
                confirmLabel={m.community.deletePost}
                onConfirm={() => removePost.mutate()}
              />
            ) : null}
          </>
        )}
      </QueryView>
      <section aria-labelledby="comments" className="flex flex-col gap-3">
        <h2 id="comments" className="text-lg font-semibold">
          {m.community.comment}
        </h2>
        {comments.isPending ? (
          <ListSkeleton rows={2} />
        ) : list.length === 0 ? (
          <p className="text-muted-foreground">{m.community.noComments}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {list.map((c) => (
              <li key={c.id} className="flex flex-col gap-1 rounded-[var(--hb-radius-m)] border border-border bg-card p-3" data-testid="comment">
                <div className="flex items-center gap-2 text-sm">
                  <bdi className="font-semibold">{c.club?.name ?? c.author?.displayName}</bdi>
                  <span className="text-muted-foreground">· {fmt.date(c.createdAt)}</span>
                  <span className="ms-auto flex gap-1">
                    {c.author && c.author.id !== me.data?.id ? <ReportButton targetType="comment" targetId={c.id} size="icon" testId="comment-report" /> : null}
                    {c.viewer.canDelete ? (
                      <Button variant="ghost" size="sm" onClick={() => removeComment.mutate(c.id)}>
                        {m.community.deleteComment}
                      </Button>
                    ) : null}
                  </span>
                </div>
                <p className="whitespace-pre-line" dir="auto">
                  {c.body}
                </p>
              </li>
            ))}
          </ul>
        )}
        <LoadMore query={comments} />
        <form onSubmit={submit} className="flex flex-col gap-2">
          <label htmlFor="comment-body" className="sr-only">
            {m.community.commentPlaceholder}
          </label>
          <Textarea id="comment-body" rows={2} maxLength={2000} placeholder={m.community.commentPlaceholder} value={body} onChange={(e) => setBody(e.target.value)} dir="auto" />
          <Button type="submit" className="self-end" disabled={!body.trim() || add.isPending} data-testid="comment-send">
            {m.community.send}
          </Button>
        </form>
      </section>
    </Page>
  );
}

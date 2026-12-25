'use client';

import { apiKey, flattenPages, nextCursor, unwrap, type components } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { StarIcon } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { EmptyBlock, ListSkeleton, LoadMore, Page, PageHeader, useFormat } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { can, useClub } from '@/features/club/hooks';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

type Review = components['schemas']['ReviewView'];

/** C21: the club's reviews with the rating summary; staff with `community.moderate` reply (one public reply, editable; BR-REV-2). */
export default function ClubReviews() {
  const { clubId } = useParams<{ clubId: string }>();
  const { m, f } = useI18n();
  const fmt = useFormat();
  const club = useClub(clubId);
  const params = { path: { clubId } };
  const reviews = useInfiniteQuery({
    queryKey: apiKey('/v1/clubs/{clubId}/reviews', params),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/clubs/{clubId}/reviews', { params: { ...params, query: { cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
  });
  const summary = reviews.data?.pages[0]?.summary;
  const list = flattenPages(reviews.data?.pages);
  const canReply = can(club.data, 'community.moderate');
  return (
    <Page>
      <PageHeader title={m.clubManage.reviewsTitle} lead={m.clubManage.reviewsLead} />
      {summary && summary.count > 0 ? (
        <section className="flex flex-wrap items-center gap-6 rounded-[var(--hb-radius-l)] border border-border bg-card p-4" data-testid="club-reviews-summary">
          <div className="flex flex-col">
            <span className="text-3xl font-semibold tabular-nums">{summary.average != null ? fmt.number(summary.average) : '–'}</span>
            <span className="text-sm text-muted-foreground">{f(m.clubManage.reviewCount, { n: fmt.number(summary.count) })}</span>
          </div>
          <ul className="flex min-w-48 flex-1 flex-col gap-1" aria-label={m.clubManage.reviewsTitle}>
            {(['5', '4', '3', '2', '1'] as const).map((k) => (
              <li key={k} className="flex items-center gap-2 text-sm">
                <span className="w-16">{f(m.clubManage.stars, { n: k })}</span>
                <span className="h-2 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
                  <span className="block h-full bg-primary" style={{ width: `${(summary.distribution[k] / summary.count) * 100}%` }} />
                </span>
                <span className="w-8 text-end tabular-nums">{fmt.number(summary.distribution[k])}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {reviews.isPending ? (
        <ListSkeleton />
      ) : reviews.isError ? (
        <ErrorState error={reviews.error} onRetry={() => void reviews.refetch()} />
      ) : list.length === 0 ? (
        <EmptyBlock title={m.clubManage.reviewsEmpty} body={m.clubManage.reviewsEmptyBody} />
      ) : (
        <ul className="flex flex-col gap-3">
          {list.map((r) => (
            <ReviewItem key={r.id} review={r} canReply={canReply} />
          ))}
        </ul>
      )}
      <LoadMore query={reviews} />
    </Page>
  );
}

function Stars({ rating }: { rating: number }) {
  const { f, m } = useI18n();
  return (
    <span className="flex items-center gap-0.5" role="img" aria-label={f(m.clubManage.stars, { n: String(rating) })}>
      {[1, 2, 3, 4, 5].map((i) => (
        <StarIcon key={i} className={`size-4 ${i <= rating ? 'fill-current text-amber-500' : 'text-muted-foreground'}`} aria-hidden />
      ))}
    </span>
  );
}

function ReviewItem({ review: r, canReply }: { review: Review; canReply: boolean }) {
  const { m, errorMessage } = useI18n();
  const fmt = useFormat();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(r.reply?.body ?? '');
  const reply = useMutation({
    mutationFn: () => unwrap(api().PUT('/v1/reviews/{reviewId}/reply', { params: { path: { reviewId: r.id } }, body: { body: body.trim() } })),
    onSuccess: async () => {
      setEditing(false);
      toast.success(m.clubManage.replySaved);
      await queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/reviews') });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <li className="flex flex-col gap-2 rounded-[var(--hb-radius-l)] border border-border bg-card p-4" data-testid="club-review">
      <div className="flex flex-wrap items-center gap-2">
        <Stars rating={r.rating} />
        <bdi className="font-semibold">{r.author?.displayName ?? m.clubManage.deletedUser}</bdi>
        <span className="text-sm text-muted-foreground">
          <bdi>{r.activity.title}</bdi> · {fmt.date(r.sessionStartsAt, { dateStyle: 'medium' })}
        </span>
        {r.status !== 'active' ? <span className="rounded-full bg-muted px-2.5 py-0.5 text-sm">{m.clubManage.hiddenReview}</span> : null}
      </div>
      {r.body ? (
        <p className="whitespace-pre-line" dir="auto">
          {r.body}
        </p>
      ) : null}
      {r.reply && !editing ? (
        <div className="ms-4 flex flex-col gap-1 border-s-2 border-border ps-3" data-testid="club-review-reply">
          <span className="text-sm font-medium">
            {m.clubManage.yourReply}
            {r.reply.editedAt ? <span className="text-muted-foreground"> · {m.clubManage.edited}</span> : null}
          </span>
          <p className="whitespace-pre-line text-sm" dir="auto">
            {r.reply.body}
          </p>
        </div>
      ) : null}
      {canReply && r.status === 'active' ? (
        editing ? (
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              reply.mutate();
            }}
          >
            <Textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={2000} aria-label={m.clubManage.yourReply} dir="auto" data-testid="club-review-reply-body" />
            <div className="flex gap-2">
              <Button type="submit" disabled={reply.isPending || body.trim().length === 0} data-testid="club-review-reply-send">
                {m.clubManage.sendReply}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
                {m.common.cancel}
              </Button>
            </div>
          </form>
        ) : (
          <Button variant="secondary" size="sm" className="self-start" onClick={() => setEditing(true)} data-testid="club-review-reply-open">
            {r.reply ? m.clubManage.editReply : m.clubManage.reply}
          </Button>
        )
      ) : null}
    </li>
  );
}

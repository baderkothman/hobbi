'use client';

import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery } from '@tanstack/react-query';
import { StarIcon } from 'lucide-react';
import Link from 'next/link';
import { EmptyBlock, ListSkeleton, LoadMore, useFormat } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

export function Stars({ rating }: { rating: number }) {
  const { f, m } = useI18n();
  return (
    <span className="flex items-center gap-0.5" role="img" aria-label={f(m.clubManage.stars, { n: String(rating) })}>
      {[1, 2, 3, 4, 5].map((i) => (
        <StarIcon key={i} className={`size-4 ${i <= rating ? 'fill-current text-amber-500' : 'text-muted-foreground'}`} aria-hidden />
      ))}
    </span>
  );
}

/**
 * The club's public reviews (E03, E06): the rating summary and the reviews with the club's reply,
 * newest first. `limit` shows a preview with a link to the club's Reviews tab. `grid` (Stitch E03) puts
 * the summary beside the title and the reviews in up to three columns.
 */
export function ClubReviews({ clubId, limit, title, layout = 'list' }: { clubId: string; limit?: number; title?: string; layout?: 'list' | 'grid' }) {
  const { m, f, locale } = useI18n();
  const fmt = useFormat();
  const params = { path: { clubId } };
  const reviews = useInfiniteQuery({
    queryKey: apiKey('/v1/clubs/{clubId}/reviews', { ...params, query: { limit: limit ?? 20 } }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/clubs/{clubId}/reviews', { params: { ...params, query: { cursor: pageParam, limit: limit ?? 20 } } })),
    getNextPageParam: nextCursor,
  });
  const summary = reviews.data?.pages[0]?.summary;
  const list = flattenPages(reviews.data?.pages).filter((r) => r.status === 'active');
  return (
    <section className="flex flex-col gap-3" aria-label={title ?? m.publicReviews.title} data-testid="public-reviews">
      <div className={layout === 'grid' ? 'flex flex-wrap items-baseline justify-between gap-2' : 'contents'}>
        {title ? <h2 className="text-lg font-semibold">{title}</h2> : null}
        {summary && summary.count > 0 ? (
          <p className="flex items-center gap-2" data-testid="public-reviews-summary">
            {layout === 'grid' ? <StarIcon className="size-4 fill-current text-amber-500" aria-hidden /> : <Stars rating={Math.round(summary.average ?? 0)} />}
            <span className="font-semibold tabular-nums">{summary.average != null ? fmt.number(summary.average) : '–'}</span>
            <span className="text-sm text-muted-foreground">{f(m.clubManage.reviewCount, { n: fmt.number(summary.count) })}</span>
          </p>
        ) : null}
      </div>
      {reviews.isPending ? (
        <ListSkeleton rows={2} />
      ) : reviews.isError ? (
        <ErrorState error={reviews.error} onRetry={() => void reviews.refetch()} />
      ) : list.length === 0 ? (
        <EmptyBlock title={m.publicReviews.empty} />
      ) : (
        <ul className={layout === 'grid' ? 'grid gap-3 sm:grid-cols-2 lg:grid-cols-3' : 'flex flex-col gap-3'}>
          {list.map((r) => (
            <li key={r.id} className="flex flex-col gap-1.5 rounded-[var(--hb-radius-l)] border border-border bg-card p-4" data-testid="public-review">
              <div className="flex flex-wrap items-center gap-2">
                <Stars rating={r.rating} />
                <bdi className="font-medium">{r.author?.displayName ?? m.clubManage.deletedUser}</bdi>
                <span className="text-sm text-muted-foreground">
                  <bdi>{r.activity.title}</bdi> · <span suppressHydrationWarning>{fmt.date(r.sessionStartsAt, { dateStyle: 'medium' })}</span>
                </span>
              </div>
              {r.body ? (
                <p className="whitespace-pre-line" dir="auto">
                  {r.body}
                </p>
              ) : null}
              {r.reply ? (
                <div className="ms-4 border-s-2 border-border ps-3" data-testid="public-review-reply">
                  <span className="text-sm font-medium">{f(m.explore.clubReply, { club: r.club.name })}</span>
                  <p className="whitespace-pre-line text-sm" dir="auto">
                    {r.reply.body}
                  </p>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {limit ? (
        summary && summary.count > list.length ? (
          <Link href={`/${locale}/clubs/${clubId}?tab=reviews`} className="self-start text-sm font-medium underline-offset-4 hover:underline" data-testid="public-reviews-all">
            {m.publicReviews.seeAll}
          </Link>
        ) : null
      ) : (
        <LoadMore query={reviews} />
      )}
    </section>
  );
}

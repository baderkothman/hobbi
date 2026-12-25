'use client';

import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery } from '@tanstack/react-query';
import { StarIcon } from 'lucide-react';
import Link from 'next/link';
import { EmptyBlock, ListSkeleton, LoadMore, Page, PageHeader, useFormat } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

/** E21: reviews you wrote, newest first, with the club's reply. */
export default function MyReviews() {
  const { m, f, locale } = useI18n();
  const fmt = useFormat();
  const reviews = useInfiniteQuery({
    queryKey: apiKey('/v1/me/reviews'),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/me/reviews', { params: { query: { cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
  });
  const list = flattenPages(reviews.data?.pages);
  return (
    <Page>
      <PageHeader title={m.explore.reviewsTitle} lead={m.explore.reviewsLead} backHref={`/${locale}/me`} />
      {reviews.isPending ? (
        <ListSkeleton />
      ) : reviews.isError ? (
        <ErrorState error={reviews.error} onRetry={() => void reviews.refetch()} />
      ) : list.length === 0 ? (
        <EmptyBlock title={m.explore.reviewsEmpty} body={m.explore.reviewsEmptyBody} />
      ) : (
        <ul className="flex flex-col gap-3">
          {list.map((r) => (
            <li key={r.id} className="flex flex-col gap-2 rounded-[var(--hb-radius-l)] border border-border bg-card p-4" data-testid="my-review">
              <div className="flex flex-wrap items-center gap-2">
                <span className="flex items-center gap-0.5" role="img" aria-label={f(m.clubManage.stars, { n: String(r.rating) })}>
                  {[1, 2, 3, 4, 5].map((i) => (
                    <StarIcon key={i} className={`size-4 ${i <= r.rating ? 'fill-current text-amber-500' : 'text-muted-foreground'}`} aria-hidden />
                  ))}
                </span>
                <Link href={`/${locale}/activities/${r.activity.id}`} className="font-semibold underline-offset-4 hover:underline">
                  <bdi>{r.activity.title}</bdi>
                </Link>
                <span className="text-sm text-muted-foreground">
                  <bdi>{r.club.name}</bdi> · {fmt.date(r.sessionStartsAt, { dateStyle: 'medium' })}
                </span>
                {r.status !== 'active' ? <span className="rounded-full bg-muted px-2.5 py-0.5 text-sm">{m.clubManage.hiddenReview}</span> : null}
              </div>
              {r.body ? (
                <p className="whitespace-pre-line" dir="auto">
                  {r.body}
                </p>
              ) : null}
              {r.reply ? (
                <div className="ms-4 border-s-2 border-border ps-3" data-testid="my-review-reply">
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
      <LoadMore query={reviews} />
    </Page>
  );
}

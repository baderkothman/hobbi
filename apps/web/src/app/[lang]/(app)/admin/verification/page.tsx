'use client';

import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery } from '@tanstack/react-query';
import { ChevronRightIcon } from 'lucide-react';
import Link from 'next/link';
import { EmptyBlock, ListSkeleton, LoadMore, Page, PageHeader, useFormat } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { StatusBadge } from '@/components/status-badge';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

/** AD07: open verification requests, oldest first. */
export default function AdminVerificationQueue() {
  const { m, f, locale } = useI18n();
  const fmt = useFormat();
  const queue = useInfiniteQuery({
    queryKey: apiKey('/v1/admin/verification-requests'),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/admin/verification-requests', { params: { query: { cursor: pageParam, limit: 25 } } })),
    getNextPageParam: nextCursor,
  });
  const list = flattenPages(queue.data?.pages);
  return (
    <Page wide>
      <PageHeader title={m.adminVerification.title} lead={m.adminVerification.lead} />
      {queue.isPending ? (
        <ListSkeleton />
      ) : queue.isError ? (
        <ErrorState error={queue.error} onRetry={() => void queue.refetch()} />
      ) : list.length === 0 ? (
        <EmptyBlock title={m.adminVerification.empty} body={m.adminVerification.emptyBody} />
      ) : (
        <div className="overflow-x-auto rounded-[var(--hb-radius-l)] border border-border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-start text-muted-foreground">
                <th className="px-4 py-3 text-start font-semibold">{m.adminVerification.club}</th>
                <th className="px-4 py-3 text-start font-semibold">{m.common.details}</th>
                <th className="px-4 py-3 text-start font-semibold">{m.verification.status}</th>
                <th className="px-4 py-3">
                  <span className="sr-only">{m.adminVerification.open}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id} className="border-b border-border last:border-0 hover:bg-muted/50" data-testid="verification-row">
                  <td className="px-4 py-3 font-semibold">
                    <bdi>{r.club.name}</bdi>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">{f(m.adminVerification.submitted, { time: fmt.date(r.submittedAt) })}</td>
                  <td className="px-4 py-3">
                    <StatusBadge domain="verificationRequest" status={r.status} />
                  </td>
                  <td className="px-4 py-3 text-end">
                    <Link href={`/${locale}/admin/verification/${r.id}`} className="inline-flex min-h-11 items-center gap-1 font-semibold text-accent-text">
                      {m.adminVerification.open}
                      <ChevronRightIcon className="size-4 rtl:-scale-x-100" aria-hidden />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <LoadMore query={queue} />
    </Page>
  );
}

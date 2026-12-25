'use client';

import { apiKey, flattenPages, nextCursor, unwrap, type components } from '@hobbi/api-client';
import { useInfiniteQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { EmptyBlock, ListSkeleton, LoadMore, Page, PageHeader, useFormat } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { StatusBadge } from '@/components/status-badge';
import { Button } from '@/components/ui/button';
import { Filters, FilterSelect, oneOf, Row, useUrlFilters } from '@/features/admin/ui';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

type S = components['schemas'];
const STATUSES: S['CampaignStatus'][] = ['draft', 'scheduled', 'sending', 'sent', 'cancelled', 'failed'];

/** AD13: every club campaign, newest first, by status or for one club (opened from AD05). Read-only. */
export default function AdminCampaigns() {
  const { m, f, locale, catalog } = useI18n();
  const fmt = useFormat();
  const filters = useUrlFilters();
  const status = oneOf(STATUSES, filters.get('status'));
  const clubId = filters.get('clubId');
  const query = { ...(status ? { status } : {}), ...(clubId ? { clubId } : {}) };
  const campaigns = useInfiniteQuery({
    queryKey: apiKey('/v1/admin/campaigns', { query }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/admin/campaigns', { params: { query: { ...query, cursor: pageParam, limit: 50 } } })),
    getNextPageParam: nextCursor,
  });
  const list = flattenPages(campaigns.data?.pages);
  return (
    <Page wide>
      <PageHeader title={m.admin.campaignsTitle} lead={m.admin.campaignsLead} />
      <Filters>
        <FilterSelect value={status} options={STATUSES.map((s) => ({ value: s, label: catalog.status.campaign[s] }))} allLabel={m.admin.allStatuses} label={m.admin.allStatuses} onChange={(v) => filters.set({ status: v })} />
        {clubId ? (
          <Button variant="ghost" onClick={() => filters.set({ clubId: undefined })}>
            {m.admin.filteredClub} · {m.admin.clearFilter}
          </Button>
        ) : null}
      </Filters>
      {campaigns.isPending ? (
        <ListSkeleton />
      ) : campaigns.isError ? (
        <ErrorState error={campaigns.error} onRetry={() => void campaigns.refetch()} />
      ) : list.length === 0 ? (
        <EmptyBlock title={m.admin.campaignsEmpty} />
      ) : (
        <ul className="flex flex-col gap-2">
          {list.map((c) => (
            <Row key={c.id} testId="admin-campaign">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <bdi className="font-semibold">{c.title}</bdi>
                  <StatusBadge domain="campaign" status={c.status} />
                  <span className="rounded-full bg-muted px-2.5 py-0.5 text-sm">{catalog.campaignTypes[c.type]}</span>
                  <span className="rounded-full bg-muted px-2.5 py-0.5 text-sm">{catalog.campaignAudiences[c.audience]}</span>
                </div>
                <p className="line-clamp-2 text-sm" dir="auto">
                  {c.body}
                </p>
                <span className="text-sm text-muted-foreground">
                  <Link href={`/${locale}/admin/clubs/${c.clubId}`} className="underline-offset-4 hover:underline">
                    {m.admin.clubsTitle}
                  </Link>
                  {' · '}
                  {c.sentAt
                    ? f(m.admin.sentAt, { time: fmt.date(c.sentAt) })
                    : c.scheduledAt
                      ? f(m.admin.scheduledFor, { time: fmt.date(c.scheduledAt) })
                      : f(m.admin.created, { time: fmt.date(c.createdAt) })}
                  {c.recipientCount != null ? ` · ${f(m.admin.recipients, { n: fmt.number(c.recipientCount) })}` : ''}
                </span>
                {c.failureReason ? <span className="text-sm text-coral-ink">{f(m.admin.failure, { reason: c.failureReason })}</span> : null}
              </div>
            </Row>
          ))}
        </ul>
      )}
      <LoadMore query={campaigns} />
    </Page>
  );
}

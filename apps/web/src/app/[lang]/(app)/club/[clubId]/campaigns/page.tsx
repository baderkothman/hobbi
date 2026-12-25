'use client';

import { apiKey, flattenPages, nextCursor, unwrap, type components } from '@hobbi/api-client';
import { useInfiniteQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { EmptyBlock, ListSkeleton, LoadMore, Page, PageHeader, useFormat } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { StatusBadge } from '@/components/status-badge';
import { buttonVariants } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

type Status = components['schemas']['CampaignStatus'];
const TABS = ['all', 'draft', 'scheduled', 'sent', 'failed'] as const;

/** C19: the club's campaigns, newest first, by status; each opens C20. */
export default function Campaigns() {
  const { clubId } = useParams<{ clubId: string }>();
  const { m, f, locale, catalog } = useI18n();
  const fmt = useFormat();
  const [tab, setTab] = useState<(typeof TABS)[number]>('all');
  const status: Status | undefined = tab === 'all' ? undefined : tab;
  const params = { path: { clubId } };
  const campaigns = useInfiniteQuery({
    queryKey: apiKey('/v1/clubs/{clubId}/campaigns', { ...params, query: { status } }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/clubs/{clubId}/campaigns', { params: { ...params, query: { status, cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
  });
  const list = flattenPages(campaigns.data?.pages);
  const base = `/${locale}/club/${clubId}/campaigns`;
  return (
    <Page>
      <PageHeader
        title={m.clubGrow.campaignsTitle}
        lead={m.clubGrow.campaignsLead}
        actions={
          <Link href={`${base}/new`} className={buttonVariants()} data-testid="campaign-new">
            {m.clubGrow.newCampaign}
          </Link>
        }
      />
      <Tabs value={tab} onValueChange={(v) => setTab(v as (typeof TABS)[number])}>
        <TabsList className="flex-wrap">
          {TABS.map((t) => (
            <TabsTrigger key={t} value={t} className="min-h-10 px-4">
              {t === 'all' ? m.clubGrow.allCampaigns : catalog.status.campaign[t]}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {campaigns.isPending ? (
        <ListSkeleton />
      ) : campaigns.isError ? (
        <ErrorState error={campaigns.error} onRetry={() => void campaigns.refetch()} />
      ) : list.length === 0 ? (
        <EmptyBlock title={m.clubGrow.campaignsEmpty} body={m.clubGrow.campaignsEmptyBody} />
      ) : (
        <ul className="flex flex-col gap-2">
          {list.map((c) => (
            <li key={c.id}>
              <Link href={`${base}/${c.id}`} className="flex flex-wrap items-center gap-2 rounded-[var(--hb-radius-l)] border border-border bg-card p-4 hover:bg-muted/50" data-testid="campaign">
                <bdi className="font-semibold">{c.title}</bdi>
                <StatusBadge domain="campaign" status={c.status} />
                <span className="text-sm text-muted-foreground">
                  {catalog.campaignTypes[c.type]} · {catalog.campaignAudiences[c.audience]}
                </span>
                <span className="ms-auto text-sm text-muted-foreground">
                  {c.sentAt
                    ? f(m.admin.sentAt, { time: fmt.date(c.sentAt) })
                    : c.scheduledAt
                      ? f(m.admin.scheduledFor, { time: fmt.date(c.scheduledAt) })
                      : f(m.admin.created, { time: fmt.date(c.createdAt) })}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <LoadMore query={campaigns} />
    </Page>
  );
}

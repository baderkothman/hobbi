'use client';

import { flattenPages } from '@hobbi/api-client';
import { CalendarClockIcon, PencilIcon, PlusIcon } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { CategoryChip, EmptyBlock, ListSkeleton, LoadMore, Page, PageHeader, useFormat } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useClubActivities } from '@/features/club/hooks';
import { useI18n } from '@/lib/i18n-context';

const TABS = ['draft', 'published', 'unpublished'] as const;

/** C07: the club's activities by status. The tab lives in the URL. */
export default function ClubActivitiesPage() {
  const { clubId } = useParams<{ clubId: string }>();
  const { m, locale } = useI18n();
  const f = useFormat();
  const router = useRouter();
  const requested = useSearchParams().get('status');
  const tab = TABS.find((t) => t === requested) ?? 'draft';
  const activities = useClubActivities(clubId, tab);
  const base = `/${locale}/club/${clubId}/activities`;
  const list = flattenPages(activities.data?.pages);

  return (
    <Page wide>
      <PageHeader
        title={m.activities.title}
        actions={
          <Link href={`${base}/new`} className={buttonVariants()} data-testid="activity-new">
            <PlusIcon data-icon="inline-start" aria-hidden />
            {m.activities.new}
          </Link>
        }
      />
      <Tabs value={tab} onValueChange={(v) => router.replace(`${base}?status=${v}`)}>
        <TabsList>
          {TABS.map((t) => (
            <TabsTrigger key={t} value={t} className="min-h-10 px-4">
              {m.activities.tabs[t]}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {activities.isPending ? (
        <ListSkeleton />
      ) : activities.isError ? (
        <ErrorState error={activities.error} onRetry={() => void activities.refetch()} />
      ) : list.length === 0 ? (
        <EmptyBlock title={m.activities.empty} body={m.activities.emptyBody} />
      ) : (
        <ul className="flex flex-col gap-2">
          {list.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-3 rounded-[var(--hb-radius-l)] border border-border bg-card p-3" data-testid="club-activity">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <bdi className="truncate font-semibold">{a.title}</bdi>
                <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                  <CategoryChip category={a.category} />
                  <span>{f.money(a.price)}</span>
                  {a.management?.unpublishedByAdmin ? <Badge variant="negative">{m.activities.lockedByAdmin}</Badge> : null}
                </div>
              </div>
              <div className="flex gap-2">
                <Link href={`${base}/${a.id}/edit`} className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
                  <PencilIcon data-icon="inline-start" aria-hidden />
                  {m.ui.edit}
                </Link>
                <Link href={`${base}/${a.id}/schedule`} className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
                  <CalendarClockIcon data-icon="inline-start" aria-hidden />
                  {m.activities.schedule}
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
      <LoadMore query={activities} />
    </Page>
  );
}

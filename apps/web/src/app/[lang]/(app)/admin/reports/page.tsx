'use client';

import { apiKey, flattenPages, nextCursor, unwrap, type components } from '@hobbi/api-client';
import { useInfiniteQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { cn } from 'cn';
import { EmptyBlock, ListSkeleton, LoadMore, Page, PageHeader, useFormat } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { isOverdue, reportAge, ReportCase } from '@/features/admin/report-case';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

type TargetType = components['schemas']['ReportTargetType'];
const STATUSES = ['queue', 'open', 'escalated', 'dismissed', 'actioned'] as const;
const TYPES: TargetType[] = ['user', 'post', 'comment', 'story', 'message', 'club', 'activity', 'review', 'media'];

/**
 * AD11: the admins' queue (escalated, plus open reports outside any club community; Q-40), oldest
 * first, with how long each has waited. On wide screens the chosen case opens beside the queue
 * (`?case=`, UI-UX plan P4.1); each row is still a link to the case's own page.
 */
export default function AdminReports() {
  const { m, f, locale } = useI18n();
  const fmt = useFormat();
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const status = STATUSES.find((s) => s === search.get('status')) ?? 'queue';
  const targetType = TYPES.find((t) => t === search.get('type'));
  const query = { ...(status === 'queue' ? {} : { status }), ...(targetType ? { targetType } : {}) };
  const reports = useInfiniteQuery({
    queryKey: apiKey('/v1/admin/reports', { query }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/admin/reports', { params: { query: { ...query, cursor: pageParam, limit: 50 } } })),
    getNextPageParam: nextCursor,
  });
  const selected = search.get('case');
  const go = (patch: { status?: string; type?: string; case?: string }) => {
    const next = new URLSearchParams({ status, ...(targetType ? { type: targetType } : {}), ...(selected && !patch.status && !patch.type ? { case: selected } : {}), ...patch });
    if (next.get('type') === 'all') next.delete('type');
    if (!next.get('case')) next.delete('case');
    router.replace(`${pathname}?${next.toString()}`);
  };
  const list = flattenPages(reports.data?.pages);
  return (
    <Page wide>
      <PageHeader title={m.safety.adminTitle} lead={m.safety.adminLead} />
      <div className="flex flex-wrap items-center gap-3">
        {/* Five statuses are wider than a phone (438 px at 412): scroll the row itself, never the page. */}
        <Tabs value={status} onValueChange={(v) => go({ status: v })} className="max-w-full overflow-x-auto">
          <TabsList>
            {STATUSES.map((s) => (
              <TabsTrigger key={s} value={s} className="min-h-10 px-4">
                {s === 'queue' ? m.safety.adminTitle : m.safety.statuses[s]}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <Select value={targetType ?? 'all'} onValueChange={(v) => go({ type: v })}>
          <SelectTrigger className="min-h-10 w-48" aria-label={m.safety.allTypes}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{m.safety.allTypes}</SelectItem>
            {TYPES.map((t) => (
              <SelectItem key={t} value={t}>
                {m.safety.targets[t]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {reports.isPending ? (
        <ListSkeleton />
      ) : reports.isError ? (
        <ErrorState error={reports.error} onRetry={() => void reports.refetch()} />
      ) : list.length === 0 ? (
        <EmptyBlock title={m.safety.adminEmpty} body={m.safety.adminEmptyBody} />
      ) : (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col gap-2">
            <ul className="flex flex-col gap-2">
              {list.map((r) => {
                const overdue = (r.status === 'open' || r.status === 'escalated') && isOverdue(r.createdAt);
                return (
                  <li key={r.id}>
                    <Link
                      href={`/${locale}/admin/reports/${r.id}`}
                      onClick={(e) => {
                        // Wide screens: open beside the queue. Modified clicks and narrow screens follow the link.
                        if (e.metaKey || e.ctrlKey || e.shiftKey || !window.matchMedia('(min-width: 1280px)').matches) return;
                        e.preventDefault();
                        go({ case: r.id });
                      }}
                      aria-current={selected === r.id ? 'true' : undefined}
                      className={cn(
                        'flex flex-wrap items-center gap-2 rounded-[var(--hb-radius-l)] border bg-card p-4 hover:bg-muted/50',
                        selected === r.id ? 'border-primary ring-1 ring-primary' : 'border-border',
                      )}
                      data-testid="admin-report"
                    >
                      <span className="font-semibold">{f(m.safety.reportedTarget, { target: m.safety.targets[r.targetType] })}</span>
                      <span className="rounded-full bg-muted px-2.5 py-0.5 text-sm">{m.safety.reasons[r.reason]}</span>
                      <span className="rounded-full bg-muted px-2.5 py-0.5 text-sm">{m.safety.statuses[r.status]}</span>
                      <span className={cn('ms-auto text-sm tabular-nums', overdue ? 'font-semibold text-coral-ink' : 'text-muted-foreground')} title={fmt.date(r.createdAt)}>
                        {f(m.adminCase.waiting, { age: reportAge(r.createdAt, locale) })}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
            <LoadMore query={reports} />
          </div>
          <section className="hidden min-w-0 rounded-[var(--hb-radius-l)] border border-border bg-surface-2 p-5 xl:block" aria-label={m.safety.adminTitle}>
            {selected ? (
              <ReportCase key={selected} reportId={selected} embedded onDone={() => go({ case: '' })} />
            ) : (
              <p className="text-muted-foreground">{m.adminCase.pick}</p>
            )}
          </section>
        </div>
      )}
    </Page>
  );
}

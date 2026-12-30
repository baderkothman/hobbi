'use client';

import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery } from '@tanstack/react-query';
import { FileIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { EmptyBlock, ListSkeleton, LoadMore, Page, PageHeader, useFormat } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { StatusBadge } from '@/components/status-badge';
import { buttonVariants } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

const KINDS = ['initial', 'appeal'] as const;
const STATUSES = ['open', 'escalated', 'approved', 'rejected'] as const;

/** AD09: oldest first; new uploads or appeals, by status (default: open). Each case carries a short-lived preview. */
export default function ModerationQueue() {
  const { m, f, locale } = useI18n();
  const fmt = useFormat();
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const kind = KINDS.find((k) => k === search.get('kind')) ?? 'initial';
  const status = STATUSES.find((s) => s === search.get('status')) ?? 'open';
  const query = { kind, status };
  const cases = useInfiniteQuery({
    queryKey: apiKey('/v1/admin/moderation-cases', { query }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/admin/moderation-cases', { params: { query: { ...query, cursor: pageParam, limit: 30 } } })),
    getNextPageParam: nextCursor,
  });
  const list = flattenPages(cases.data?.pages);
  const go = (patch: Record<string, string>) => router.replace(`${pathname}?${new URLSearchParams({ kind, status, ...patch }).toString()}`);
  const cols = 'lg:grid lg:grid-cols-[3.5rem_minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1fr)_7rem_6rem] lg:items-center lg:gap-4';
  return (
    <Page wide>
      <PageHeader title={m.moderation.title} lead={m.moderation.lead} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={kind} onValueChange={(v) => go({ kind: v })}>
          <TabsList>
            {KINDS.map((k) => (
              <TabsTrigger key={k} value={k} className="min-h-10 px-4">
                {m.moderation.kinds[k]}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          {m.moderation.columns.status}
          <Select value={status} onValueChange={(v) => go({ status: v })}>
            <SelectTrigger className="min-h-10 w-44" data-testid="moderation-status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STATUSES.map((x) => (
                <SelectItem key={x} value={x}>
                  {m.moderation.statuses[x]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
      </div>
      {cases.isPending ? (
        <ListSkeleton />
      ) : cases.isError ? (
        <ErrorState error={cases.error} onRetry={() => void cases.refetch()} />
      ) : list.length === 0 ? (
        <EmptyBlock title={m.moderation.empty} body={m.moderation.emptyBody} />
      ) : (
        <div className="overflow-hidden rounded-[var(--hb-radius-l)] border border-border bg-card">
          <div className={`hidden border-b border-border bg-muted/50 px-4 py-2.5 text-xs font-semibold text-muted-foreground ${cols}`} aria-hidden>
            <span>{m.moderation.columns.media}</span>
            <span>{m.moderation.columns.type}</span>
            <span>{m.moderation.columns.file}</span>
            <span>{m.moderation.columns.submitted}</span>
            <span>{m.moderation.columns.status}</span>
            <span />
          </div>
          <ul className="divide-y divide-border">
            {list.map((c) => (
              <li key={c.id}>
                <Link
                  href={`/${locale}/admin/moderation/${c.id}`}
                  className={`grid grid-cols-[3.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-muted/50 ${cols}`}
                  data-testid="moderation-case"
                >
                  {c.media.kind === 'image' && c.media.url ? (
                    // eslint-disable-next-line @next/next/no-img-element -- short-lived review link
                    <img src={c.media.url} alt="" loading="lazy" className="size-12 rounded-[var(--hb-radius-m)] border border-border bg-muted object-cover max-lg:row-span-3" />
                  ) : (
                    <span className="grid size-12 place-items-center rounded-[var(--hb-radius-m)] border border-border bg-muted text-muted-foreground max-lg:row-span-3">
                      <FileIcon className="size-5" aria-hidden />
                    </span>
                  )}
                  <span>
                    <span className="rounded-full bg-muted px-2.5 py-0.5 text-sm font-medium">{m.moderation.purposes[c.media.purpose]}</span>
                  </span>
                  <span className="truncate text-sm text-muted-foreground" dir="ltr">
                    {c.media.contentType}
                    {c.media.width && c.media.height ? ` · ${c.media.width}×${c.media.height}` : ''}
                  </span>
                  <span className="text-sm text-muted-foreground max-lg:col-start-2">{f(m.moderation.submitted, { time: fmt.date(c.createdAt) })}</span>
                  <span className="max-lg:hidden">
                    <StatusBadge domain="moderation" status={c.status} />
                  </span>
                  <span className={buttonVariants({ size: 'sm', variant: 'outline', className: 'pointer-events-none max-lg:hidden' })} aria-hidden>
                    {m.moderation.open}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      <LoadMore query={cases} />
    </Page>
  );
}

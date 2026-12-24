'use client';

import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { EmptyBlock, ListSkeleton, LoadMore, Page, PageHeader, useFormat } from '@/components/kit';
import { ErrorState } from '@/components/states';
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
  return (
    <Page wide>
      <PageHeader title={m.moderation.title} lead={m.moderation.lead} />
      <div className="flex flex-wrap gap-3">
        <Tabs value={kind} onValueChange={(v) => go({ kind: v })}>
          <TabsList>
            {KINDS.map((k) => (
              <TabsTrigger key={k} value={k} className="min-h-10 px-4">
                {m.moderation.kinds[k]}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <Tabs value={status} onValueChange={(v) => go({ status: v })}>
          <TabsList>
            {STATUSES.map((s) => (
              <TabsTrigger key={s} value={s} className="min-h-10 px-4">
                {m.moderation.statuses[s]}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>
      {cases.isPending ? (
        <ListSkeleton />
      ) : cases.isError ? (
        <ErrorState error={cases.error} onRetry={() => void cases.refetch()} />
      ) : list.length === 0 ? (
        <EmptyBlock title={m.moderation.empty} body={m.moderation.emptyBody} />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((c) => (
            <li key={c.id}>
              <Link href={`/${locale}/admin/moderation/${c.id}`} className="flex flex-col gap-2 rounded-[var(--hb-radius-l)] border border-border bg-card p-3 hover:bg-muted/50" data-testid="moderation-case">
                {c.media.kind === 'image' && c.media.url ? (
                  // eslint-disable-next-line @next/next/no-img-element -- short-lived review link
                  <img src={c.media.url} alt="" className="aspect-video w-full rounded-[var(--hb-radius-m)] bg-muted object-contain" />
                ) : (
                  <div className="grid aspect-video place-items-center rounded-[var(--hb-radius-m)] bg-muted text-sm">{c.media.contentType}</div>
                )}
                <span className="font-semibold">{m.moderation.purposes[c.media.purpose]}</span>
                <span className="text-sm text-muted-foreground">{f(m.moderation.submitted, { time: fmt.date(c.createdAt) })}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <LoadMore query={cases} />
    </Page>
  );
}

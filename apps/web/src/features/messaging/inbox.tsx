'use client';

import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { cn } from 'cn';
import { EmptyBlock, ListSkeleton, LoadMore, Page, PageHeader, useFormat } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';
import { counterpartName } from './thread';

/** E18, and C18 with `asClubId`: most recent first, unread counts, the last message's text. */
export function Inbox({ asClubId, hrefFor }: { asClubId?: string; hrefFor: (conversationId: string) => string }) {
  const { m, f } = useI18n();
  const fmt = useFormat();
  const query = asClubId ? { asClubId } : {};
  const list = useInfiniteQuery({
    queryKey: apiKey('/v1/conversations', { query }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/conversations', { params: { query: { ...query, cursor: pageParam, limit: 30 } } })),
    getNextPageParam: nextCursor,
  });
  const items = flattenPages(list.data?.pages);
  return (
    <Page>
      <PageHeader title={asClubId ? m.messages.clubInbox : m.messages.title} />
      {list.isPending ? (
        <ListSkeleton />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : items.length === 0 ? (
        <EmptyBlock title={asClubId ? m.messages.clubEmpty : m.messages.empty} body={asClubId ? m.messages.clubEmptyBody : m.messages.emptyBody} />
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((c) => (
            <li key={c.id}>
              <Link href={hrefFor(c.id)} className="flex min-h-16 items-center gap-3 rounded-[var(--hb-radius-l)] border border-border bg-card p-4 hover:bg-muted/50" data-testid="conversation">
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <bdi className={cn('truncate', c.unreadCount ? 'font-semibold' : 'font-medium')}>{counterpartName(c, m.messages.unknownPerson)}</bdi>
                  {c.lastMessage ? (
                    <span className="truncate text-sm text-muted-foreground" dir="auto">
                      {c.lastMessage.mine ? `${m.messages.you}: ` : ''}
                      {c.lastMessage.removed ? m.messages.removed : c.lastMessage.body}
                    </span>
                  ) : null}
                </div>
                <div className="flex flex-col items-end gap-1">
                  {c.lastMessageAt ? <span className="text-xs text-muted-foreground">{fmt.date(c.lastMessageAt)}</span> : null}
                  {c.unreadCount ? (
                    <span className="grid min-w-6 place-items-center rounded-full bg-primary px-1.5 text-xs font-bold text-primary-foreground" aria-label={f(m.messages.unread, { n: String(c.unreadCount) })} data-testid="conversation-unread">
                      {c.unreadCount}
                    </span>
                  ) : null}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <LoadMore query={list} />
    </Page>
  );
}

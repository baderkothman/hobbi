'use client';

import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { cn } from 'cn';
import { EmptyBlock, ListSkeleton, LoadMore, useFormat } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { PersonAvatar } from '@/features/social/person-row';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';
import { counterpartName } from './thread';

/**
 * E18, and C18 with `asClubId`: most recent first, unread counts, the last message's text. On wide
 * screens it is the list pane beside the open thread (Stitch E18/E19); `activeId` marks that thread.
 */
export function Inbox({ asClubId, hrefFor, activeId }: { asClubId?: string; hrefFor: (conversationId: string) => string; activeId?: string }) {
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
  const Heading = activeId ? 'h2' : 'h1';
  return (
    <section className="flex flex-col gap-6 lg:h-full lg:min-h-0 lg:gap-0" aria-labelledby="inbox-title">
      <Heading id="inbox-title" className="text-3xl font-semibold lg:border-b lg:border-border lg:px-5 lg:py-4 lg:text-lg">
        {asClubId ? m.messages.clubInbox : m.messages.title}
      </Heading>
      <div className="flex flex-col gap-3 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
        {list.isPending ? (
          <ListSkeleton />
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        ) : items.length === 0 ? (
          <div className="lg:p-4">
            <EmptyBlock title={asClubId ? m.messages.clubEmpty : m.messages.empty} body={asClubId ? m.messages.clubEmptyBody : m.messages.emptyBody} />
          </div>
        ) : (
          <ul className="flex flex-col gap-2 lg:gap-0 lg:divide-y lg:divide-border">
            {items.map((c) => {
              const name = counterpartName(c, m.messages.unknownPerson);
              const active = c.id === activeId;
              return (
                <li key={c.id}>
                  <Link
                    href={hrefFor(c.id)}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'relative flex min-h-16 items-center gap-3 rounded-[var(--hb-radius-l)] border border-border bg-card p-4 hover:bg-muted/50 lg:rounded-none lg:border-0 lg:px-5',
                      active && 'lg:bg-primary/5 lg:before:absolute lg:before:inset-y-0 lg:before:start-0 lg:before:w-1 lg:before:bg-primary',
                    )}
                    data-testid="conversation"
                  >
                    <PersonAvatar person={{ displayName: name, avatar: c.counterpart.person?.avatar }} className="size-10" />
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <bdi className={cn('truncate', c.unreadCount ? 'font-semibold' : 'font-medium')}>{name}</bdi>
                        {c.lastMessageAt ? <span className={cn('shrink-0 text-xs', c.unreadCount ? 'font-semibold text-accent-text' : 'text-muted-foreground')}>{fmt.date(c.lastMessageAt, { dateStyle: 'short' })}</span> : null}
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        {c.lastMessage ? (
                          <span className={cn('truncate text-sm', c.unreadCount ? 'text-foreground' : 'text-muted-foreground')} dir="auto">
                            {c.lastMessage.mine ? `${m.messages.you}: ` : ''}
                            {c.lastMessage.removed ? m.messages.removed : c.lastMessage.body}
                          </span>
                        ) : (
                          <span />
                        )}
                        {c.unreadCount ? (
                          <span className="grid min-w-6 shrink-0 place-items-center rounded-full bg-primary px-1.5 text-xs font-bold text-primary-foreground" aria-label={f(m.messages.unread, { n: String(c.unreadCount) })} data-testid="conversation-unread">
                            {c.unreadCount}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        <LoadMore query={list} />
      </div>
    </section>
  );
}

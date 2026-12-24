'use client';

import { apiKey, flattenPages, nextCursor, notificationTarget, unwrap, type components } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCheckIcon, XIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { cn } from 'cn';
import { EmptyBlock, ListSkeleton, LoadMore, Page, PageHeader } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';
import { targetHref } from '@/lib/notification-links';

type Notification = components['schemas']['NotificationView'];

/**
 * E20: newest first. Titles come from the localized catalogue by `type` (G-03); the body is the
 * server's text (an activity title). Opening one marks it read and follows its deep link, if any.
 */
export default function NotificationsPage() {
  const { m, locale, catalog, errorMessage } = useI18n();
  const router = useRouter();
  const queryClient = useQueryClient();
  const list = useInfiniteQuery({
    queryKey: apiKey('/v1/notifications'),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/notifications', { params: { query: { cursor: pageParam, limit: 30 } } })),
    getNextPageParam: nextCursor,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: apiKey('/v1/notifications') });
  const markRead = useMutation({
    mutationFn: (n: Notification) => unwrap(api().POST('/v1/notifications/{notificationId}/read', { params: { path: { notificationId: n.id } } })),
    onSettled: refresh,
  });
  const markAll = useMutation({
    mutationFn: () => unwrap(api().POST('/v1/notifications/read-all')),
    onSettled: refresh,
    onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (n: Notification) => unwrap(api().DELETE('/v1/notifications/{notificationId}', { params: { path: { notificationId: n.id } } })),
    onSettled: refresh,
    onError: (e) => toast.error(errorMessage(e)),
  });
  const items = flattenPages(list.data?.pages);
  const anyUnread = items.some((n) => !n.readAt);
  const time = (iso: string) => new Intl.DateTimeFormat(locale === 'ar' ? 'ar-u-nu-latn' : 'en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));

  const open = (n: Notification) => {
    if (!n.readAt) markRead.mutate(n);
    const target = notificationTarget(n);
    if (target) router.push(targetHref(locale, target));
  };

  return (
    <Page>
      <PageHeader
        title={m.notifications.title}
        actions={
          anyUnread ? (
            <Button variant="secondary" onClick={() => markAll.mutate()} disabled={markAll.isPending}>
              <CheckCheckIcon data-icon="inline-start" aria-hidden />
              {m.notifications.markAll}
            </Button>
          ) : null
        }
      />
      {list.isPending ? (
        <ListSkeleton />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : items.length === 0 ? (
        <EmptyBlock title={m.notifications.empty} body={m.notifications.emptyBody} />
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((n) => (
            <li key={n.id} className={cn('flex items-stretch gap-1 rounded-[var(--hb-radius-l)] border bg-card', n.readAt ? 'border-border' : 'border-primary/40')} data-testid="notification">
              <button type="button" onClick={() => open(n)} className="flex min-h-16 flex-1 items-start gap-3 p-4 text-start" data-testid={`notification-${n.type}`}>
                <span className={cn('mt-2 size-2 shrink-0 rounded-full', n.readAt ? 'bg-transparent' : 'bg-primary')} aria-hidden />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className={cn(n.readAt ? 'font-medium' : 'font-semibold')}>{catalog.notifications[n.type] ?? n.title}</span>
                  {n.body ? (
                    <bdi className="truncate text-sm">{n.body}</bdi>
                  ) : null}
                  <span className="text-xs text-muted-foreground">{time(n.createdAt)}</span>
                </span>
              </button>
              <Button variant="ghost" size="icon" className="m-2 self-center" aria-label={m.notifications.remove} onClick={() => remove.mutate(n)}>
                <XIcon aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <LoadMore query={list} />
    </Page>
  );
}

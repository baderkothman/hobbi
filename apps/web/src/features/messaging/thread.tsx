'use client';

import { flattenPages, idempotencyKey, nextCursor, unwrap, type components } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeftIcon, SendIcon } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { cn } from 'cn';
import { ListSkeleton, LoadMore, useFormat } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { ReportButton } from '@/features/safety/report-dialog';
import { PersonAvatar } from '@/features/social/person-row';
import { useI18n } from '@/lib/i18n-context';
import { addMessage, conversationKey, messagesKey } from './message-cache';

type Message = components['schemas']['MessageView'];
type Conversation = components['schemas']['ConversationView'];
type Draft = { clientMessageId: string; body: string; failed: boolean };

export function counterpartName(c: Conversation, unknown: string): string {
  return c.counterpart.type === 'club' ? (c.counterpart.club?.name ?? unknown) : (c.counterpart.person?.displayName ?? unknown);
}

/**
 * E19 (and C18's thread): newest-first pages shown oldest at the top; new messages arrive over
 * realtime. Sending is optimistic with a `clientMessageId` per draft, reused on retry, so the API
 * dedupes it (BR-MSG-4) and the realtime echo replaces the pending bubble. Opening the thread and
 * every incoming message mark it read; "Seen" shows under my latest message the other side has
 * read. A club's replies are sent and shown as the club, never a staff member (BR-MSG-2).
 */
export function Thread({ conversationId, backHref }: { conversationId: string; backHref: string }) {
  const { m, locale, errorMessage } = useI18n();
  const scroller = useRef<HTMLDivElement>(null);
  const fmt = useFormat();
  const queryClient = useQueryClient();
  const params = { path: { conversationId } };
  const conversation = useQuery({ queryKey: conversationKey(conversationId), queryFn: () => unwrap(api().GET('/v1/conversations/{conversationId}', { params })) });
  const messages = useInfiniteQuery({
    queryKey: messagesKey(conversationId),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/conversations/{conversationId}/messages', { params: { ...params, query: { cursor: pageParam, limit: 30 } } })),
    getNextPageParam: nextCursor,
  });
  const [text, setText] = useState('');
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const newest = flattenPages(messages.data?.pages);
  const latestId = newest[0]?.id;

  // Read on open and whenever a newer message arrives from the other side.
  const lastMarked = useRef<string | null>(null);
  useEffect(() => {
    const latest = newest[0];
    if (!latest || latest.mine || lastMarked.current === latest.id) return;
    lastMarked.current = latest.id;
    void api()
      .POST('/v1/conversations/{conversationId}/read', { params, body: { lastReadMessageId: latest.id } })
      .then(() => queryClient.invalidateQueries({ queryKey: ['hobbi', '/v1/conversations'] }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs per newest message
  }, [latestId]);

  const send = useMutation({
    mutationFn: (d: Draft) => unwrap(api().POST('/v1/conversations/{conversationId}/messages', { params, body: { clientMessageId: d.clientMessageId, body: d.body } })),
    onSuccess: (message, d) => {
      addMessage(queryClient, message);
      setDrafts((all) => all.filter((x) => x.clientMessageId !== d.clientMessageId));
      void queryClient.invalidateQueries({ queryKey: ['hobbi', '/v1/conversations'] });
    },
    onError: (_, d) => setDrafts((all) => all.map((x) => (x.clientMessageId === d.clientMessageId ? { ...x, failed: true } : x))),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const body = text.trim();
    if (!body) return;
    const draft = { clientMessageId: idempotencyKey(), body, failed: false };
    setText('');
    setDrafts((all) => [...all, draft]);
    send.mutate(draft);
  };
  const retry = (d: Draft) => {
    setDrafts((all) => all.map((x) => (x.clientMessageId === d.clientMessageId ? { ...x, failed: false } : x)));
    send.mutate(d);
  };

  const c = conversation.data;
  const ordered = [...newest].reverse();
  const pending = drafts.filter((d) => !newest.some((x) => x.clientMessageId === d.clientMessageId));
  const readId = c?.counterpartRead?.lastReadMessageId;
  const readIndex = readId ? ordered.findIndex((x) => x.id === readId) : -1;
  const lastMineIndex = ordered.map((x) => x.mine).lastIndexOf(true);
  const seenIndex = lastMineIndex >= 0 && readIndex >= lastMineIndex ? lastMineIndex : -1;

  // In the wide two-pane layout the thread scrolls inside its pane: keep the newest message in view.
  useEffect(() => {
    const el = scroller.current;
    if (el && el.scrollHeight > el.clientHeight) el.scrollTop = el.scrollHeight;
  }, [latestId, pending.length]);

  const bubble = (msg: Message, i: number) => (
    <li key={msg.id} className={cn('flex flex-col gap-0.5', msg.mine ? 'items-end' : 'items-start')} data-testid={msg.mine ? 'message-mine' : 'message-theirs'}>
      <p
        className={cn('max-w-[80%] whitespace-pre-line rounded-[var(--hb-radius-l)] px-4 py-2', msg.mine ? 'bg-primary text-primary-foreground' : 'border border-border bg-card')}
        dir="auto"
      >
        {msg.removed ? <em>{m.messages.removed}</em> : msg.body}
      </p>
      <span className="text-xs text-muted-foreground">
        {fmt.date(msg.createdAt)}
        {i === seenIndex ? <span data-testid="message-seen"> · {m.messages.seen}</span> : null}
      </span>
      {!msg.mine && !msg.removed && msg.kind !== 'system' ? <ReportButton targetType="message" targetId={msg.id} size="icon" testId="message-report" /> : null}
    </li>
  );

  const name = c ? counterpartName(c, m.messages.unknownPerson) : m.messages.title;
  const profile = c?.counterpart.type === 'club' && c.counterpart.club ? { href: `/${locale}/clubs/${c.counterpart.club.id}`, label: m.messages.viewClub } : c?.counterpart.person ? { href: `/${locale}/people/${c.counterpart.person.id}`, label: m.messages.viewProfile } : null;

  return (
    <section className="flex flex-col gap-4 lg:h-full lg:min-h-0 lg:gap-0" aria-labelledby="thread-title">
      <Link href={backHref} className="inline-flex min-h-11 items-center gap-1 self-start text-sm font-medium text-accent-text lg:hidden">
        <ChevronLeftIcon className="size-4 rtl:-scale-x-100" aria-hidden />
        {m.ui.back}
      </Link>
      <header className="flex items-center gap-3 lg:border-b lg:border-border lg:px-5 lg:py-3">
        <PersonAvatar person={{ displayName: name, avatar: c?.counterpart.person?.avatar }} className="size-10" />
        <h1 id="thread-title" className="min-w-0 flex-1 truncate text-2xl font-semibold lg:text-lg">
          <bdi>{name}</bdi>
        </h1>
        {profile ? (
          <Link href={profile.href} className={buttonVariants({ size: 'sm', variant: 'outline' })}>
            {profile.label}
          </Link>
        ) : null}
      </header>
      <div ref={scroller} className="flex flex-col gap-3 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:px-5 lg:py-4">
        {messages.isPending ? (
          <ListSkeleton rows={3} />
        ) : messages.isError ? (
          <ErrorState error={messages.error} onRetry={() => void messages.refetch()} />
        ) : (
          <>
            <LoadMore query={messages} />
            <ol className="flex flex-col gap-3" aria-live="polite" data-testid="thread">
              {ordered.map(bubble)}
              {pending.map((d) => (
                <li key={d.clientMessageId} className="flex flex-col items-end gap-0.5" data-testid="message-pending">
                  <p className="max-w-[80%] whitespace-pre-line rounded-[var(--hb-radius-l)] bg-primary/70 px-4 py-2 text-primary-foreground" dir="auto">
                    {d.body}
                  </p>
                  {d.failed ? (
                    <button type="button" className="text-xs font-semibold text-destructive" onClick={() => retry(d)}>
                      {m.messages.failed}
                    </button>
                  ) : (
                    <span className="text-xs text-muted-foreground">{m.messages.sending}</span>
                  )}
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
      {c && !c.canSend ? (
        <Alert className="lg:rounded-none lg:border-0 lg:border-t">
          <AlertDescription>{m.messages.readOnly}</AlertDescription>
        </Alert>
      ) : (
        <form
          onSubmit={submit}
          className="surface sticky bottom-[calc(0.75rem+var(--hb-bottom-bar,0px))] flex items-end gap-2 rounded-[var(--hb-radius-l)] p-2 lg:static lg:rounded-none lg:border-x-0 lg:border-b-0 lg:border-t lg:border-border lg:p-3 lg:shadow-none"
        >
          <label htmlFor="message-body" className="sr-only">
            {m.messages.placeholder}
          </label>
          <Textarea
            id="message-body"
            rows={1}
            maxLength={4000}
            placeholder={m.messages.placeholder}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            className="min-h-11 flex-1 resize-none"
            dir="auto"
          />
          <Button type="submit" size="icon" aria-label={m.messages.send} disabled={!text.trim()} data-testid="message-send">
            <SendIcon className="rtl:-scale-x-100" aria-hidden />
          </Button>
        </form>
      )}
      {send.error && !drafts.some((d) => d.failed) ? (
        <p role="alert" className="text-sm text-destructive lg:px-5 lg:pb-2">
          {errorMessage(send.error)}
        </p>
      ) : null}
    </section>
  );
}

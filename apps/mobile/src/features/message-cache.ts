import { apiKey, type components } from '@hobbi/api-client';
import type { InfiniteData, QueryClient } from '@tanstack/react-query';

type Message = components['schemas']['MessageView'];
type Page = { data: Message[]; page: { nextCursor: string | null; hasMore: boolean } };

export const messagesKey = (conversationId: string) => apiKey('/v1/conversations/{conversationId}/messages', { path: { conversationId } });
export const conversationKey = (conversationId: string) => apiKey('/v1/conversations/{conversationId}', { path: { conversationId } });
/** Unread conversations in a club's inbox (C18), from the club variant of `unread.counts`. */
export const clubUnreadKey = (clubId: string) => ['hobbi', 'realtime', 'unread', 'club', clubId] as const;

/** Adds a message to the top of the newest-first thread cache once (same id or `clientMessageId` replaces). */
export function addMessage(queryClient: QueryClient, message: Message) {
  queryClient.setQueryData<InfiniteData<Page>>(messagesKey(message.conversationId), (data) => {
    if (!data) return data;
    const same = (m: Message) => m.id === message.id || (!!message.clientMessageId && m.clientMessageId === message.clientMessageId);
    const pages = data.pages.map((p) => ({ ...p, data: p.data.filter((m) => !same(m)) }));
    const [first, ...rest] = pages;
    return { ...data, pages: [{ ...first!, data: [message, ...first!.data] }, ...rest] };
  });
}

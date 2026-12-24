import { apiKey, type components } from '@hobbi/api-client';
import type { InfiniteData, QueryClient } from '@tanstack/react-query';

type Message = components['schemas']['MessageView'];
type Page = { data: Message[]; page: { nextCursor: string | null; hasMore: boolean } };

export const messagesKey = (conversationId: string) => apiKey('/v1/conversations/{conversationId}/messages', { path: { conversationId } });
export const conversationKey = (conversationId: string) => apiKey('/v1/conversations/{conversationId}', { path: { conversationId } });

/**
 * Puts a message at the top of the thread's newest-first cache once: an echo of our own send (same
 * `clientMessageId`) or a repeat delivery replaces the earlier copy instead of duplicating it.
 */
export function addMessage(queryClient: QueryClient, message: Message) {
  queryClient.setQueryData<InfiniteData<Page>>(messagesKey(message.conversationId), (data) => {
    if (!data) return data;
    const same = (m: Message) => m.id === message.id || (!!message.clientMessageId && m.clientMessageId === message.clientMessageId);
    const pages = data.pages.map((p) => ({ ...p, data: p.data.filter((m) => !same(m)) }));
    const [first, ...rest] = pages;
    return { ...data, pages: [{ ...first!, data: [message, ...first!.data] }, ...rest] };
  });
}

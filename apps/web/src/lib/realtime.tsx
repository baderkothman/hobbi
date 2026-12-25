'use client';

import { createRealtime, type IoFactory, type RealtimeClient, type RealtimeEvents } from '@hobbi/api-client';
import { addMessage, conversationKey, messagesKey } from '@/features/messaging/message-cache';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { io } from 'socket.io-client';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useSessionState } from '@/components/providers';
import { meKey } from './api';
import { useI18n } from './i18n-context';
import { apiBaseUrl } from './env';

export const unreadKey = ['hobbi', 'realtime', 'unread'] as const;
/** Unread conversations in a club's inbox (C18), from the club variant of `unread.counts`. */
export const clubUnreadKey = (clubId: string) => ['hobbi', 'realtime', 'unread', 'club', clubId] as const;
export type UnreadCounts = Extract<RealtimeEvents['unread.counts'], { notifications: number }>;

interface RealtimeValue {
  client: RealtimeClient | null;
  connected: boolean;
}
const RealtimeContext = createContext<RealtimeValue>({ client: null, connected: false });

/**
 * One Socket.IO connection per signed-in browser tab (FRONTEND_ARCHITECTURE §4.5). Realtime only
 * delivers; every write still goes through REST. After a reconnect everything that may have been
 * missed is refetched, because delivery is at most once.
 */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [value, setValue] = useState<RealtimeValue>({ client: null, connected: false });
  const router = useRouter();
  const { locale } = useI18n();
  const { markSignedOut } = useSessionState();
  // The socket lives as long as the provider; the sign-out path reads the latest router and locale.
  const endSession = useRef<(reason: string) => void>(() => undefined);
  useEffect(() => {
    endSession.current = (reason) => {
      markSignedOut();
      queryClient.clear();
      router.replace(`/${locale}/sign-in?reason=${reason}`);
    };
  }, [markSignedOut, queryClient, router, locale]);

  useEffect(() => {
    const client = createRealtime({
      io: io as unknown as IoFactory,
      baseUrl: apiBaseUrl(),
      withCredentials: true,
      onReconnect: () => void queryClient.invalidateQueries({ queryKey: ['hobbi'] }),
      onUnauthorized: () => void queryClient.invalidateQueries({ queryKey: meKey }),
    });
    const offs = [
      // The server ended this sign-in (J8): suspension, a password change or reset elsewhere, a revoke
      // from another device, or a sign-out in another tab. Sign out here too, with a neutral notice
      // naming why. Only an expired token keeps the page and opens the expired dialog (drafts stay).
      client.on('session.revoked', ({ reason }) => {
        if (reason === 'token_expired') void queryClient.invalidateQueries({ queryKey: meKey });
        else endSession.current(reason);
      }),
      client.on('unread.counts', (data) => {
        if ('notifications' in data) queryClient.setQueryData(unreadKey, data);
        else queryClient.setQueryData(clubUnreadKey(data.clubId), data.conversations);
      }),
      // Messaging (E18, E19, C18): delivery is at most once; a reconnect refetches everything.
      client.on('message.created', ({ message }) => {
        addMessage(queryClient, message);
        void queryClient.invalidateQueries({ queryKey: ['hobbi', '/v1/conversations'] });
      }),
      client.on('message.removed', ({ conversationId }) => void queryClient.invalidateQueries({ queryKey: messagesKey(conversationId) })),
      client.on('conversation.read', ({ conversationId }) => void queryClient.invalidateQueries({ queryKey: conversationKey(conversationId) })),
      client.on('conversation.updated', () => void queryClient.invalidateQueries({ queryKey: ['hobbi', '/v1/conversations'] })),
      client.on('notification.created', ({ notification }) => {
        void queryClient.invalidateQueries({ queryKey: ['hobbi', '/v1/notifications'] });
        // Booking and waitlist decisions change lists the person may have open (E07, E08, C10).
        if (/^(booking|waitlist)\./.test(notification.type))
          for (const path of ['/v1/me/bookings', '/v1/bookings/{bookingId}', '/v1/me/waitlist-entries', '/v1/clubs/{clubId}/bookings'])
            void queryClient.invalidateQueries({ queryKey: ['hobbi', path] });
      }),
    ];
    const socketState = (connected: boolean) => setValue({ client, connected });
    const offConnect = client.on('unread.counts', () => socketState(true));
    client.connect();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- publishing the client created by this effect
    setValue({ client, connected: false });
    return () => {
      offs.forEach((off) => off());
      offConnect();
      client.disconnect();
    };
  }, [queryClient]);

  return <RealtimeContext value={value}>{children}</RealtimeContext>;
}

export function useRealtime(): RealtimeValue {
  return useContext(RealtimeContext);
}

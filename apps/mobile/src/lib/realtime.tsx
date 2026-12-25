import { createRealtime, type IoFactory, type RealtimeClient, type RealtimeEvents } from '@hobbi/api-client';
import { addMessage, clubUnreadKey, conversationKey, messagesKey } from '@/features/message-cache';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { io } from 'socket.io-client';
import { apiBaseUrl } from './env';
import { getAccessToken, meKey, refreshAccessToken, useSession } from './session';

export const unreadKey = ['hobbi', 'realtime', 'unread'] as const;
export type UnreadCounts = Extract<RealtimeEvents['unread.counts'], { notifications: number }>;

interface RealtimeValue {
  client: RealtimeClient | null;
  /** Set once the server has sent the first event after connecting (it sends `unread.counts`). */
  connected: boolean;
}
const RealtimeContext = createContext<RealtimeValue>({ client: null, connected: false });

/**
 * One socket per signed-in app (FRONTEND_ARCHITECTURE §4.5), authenticated with the bearer token,
 * which is read again on every reconnect. The socket closes while the app is in the background.
 * An expired access token is refreshed through REST before reconnecting.
 */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const { end } = useSession();
  const [value, setValue] = useState<RealtimeValue>({ client: null, connected: false });

  useEffect(() => {
    // A refused handshake gets at most one token refresh per minute, so a refusal that isn't an
    // expiry can never turn into a refresh loop.
    let lastRefresh = 0;
    const refreshThenConnect = () => {
      if (Date.now() - lastRefresh < 60_000) return;
      lastRefresh = Date.now();
      refreshAccessToken()
        .then((token) => (token ? client.connect() : end('expired')))
        .catch(() => undefined); // offline or rate limited: the next foreground retries
    };
    const client = createRealtime({
      io: io as unknown as IoFactory,
      baseUrl: apiBaseUrl(),
      getAccessToken,
      // WebSocket first since G-15 (bearer handshakes are no longer origin-checked); polling fallback.
      transports: ['websocket', 'polling'],
      onReconnect: () => void queryClient.invalidateQueries({ queryKey: ['hobbi'] }),
      onUnauthorized: refreshThenConnect,
    });
    const offs = [
      client.on('session.revoked', ({ reason }) => {
        if (reason === 'token_expired') refreshThenConnect();
        // J8: a suspension signs the app out at once, with a neutral notice on the welcome screen.
        else if (reason === 'suspended') end('suspended');
        else void queryClient.invalidateQueries({ queryKey: meKey });
      }),
      client.on('unread.counts', (data) => {
        setValue({ client, connected: true });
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
        // Booking and waitlist decisions change lists the person may have open (E07, E08, E10, C10).
        if (/^(booking|waitlist)\./.test(notification.type))
          for (const path of ['/v1/me/bookings', '/v1/bookings/{bookingId}', '/v1/me/waitlist-entries', '/v1/clubs/{clubId}/bookings'])
            void queryClient.invalidateQueries({ queryKey: ['hobbi', path] });
      }),
    ];
    client.connect();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- publishing the client this effect created
    setValue({ client, connected: false });
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') client.connect();
      else if (state === 'background') {
        client.disconnect();
        setValue({ client, connected: false });
      }
    });
    return () => {
      offs.forEach((off) => off());
      appState.remove();
      client.disconnect();
    };
  }, [queryClient, end]);

  return <RealtimeContext value={value}>{children}</RealtimeContext>;
}

export function useRealtime(): RealtimeValue {
  return useContext(RealtimeContext);
}

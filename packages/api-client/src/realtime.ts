import type { components } from '@hobbi/types';

type S = components['schemas'];

/**
 * Server → client events (WEBSOCKET_EVENTS.md). Payload types mirror `@hobbi/validation/realtime`;
 * the spec file checks they stay identical.
 */
export interface RealtimeEvents {
  'message.created': { conversationId: string; message: S['MessageView'] };
  'message.removed': { conversationId: string; messageId: string };
  'conversation.read': {
    conversationId: string;
    reader: { userId: string } | { clubId: string };
    lastReadMessageId: string;
    readAt: string;
  };
  'conversation.updated': { conversationId: string; asClubId: string | null; muted: boolean; unreadCount: number };
  'notification.created': { notification: S['NotificationView'] };
  'unread.counts': { notifications: number; conversations: number } | { clubId: string; conversations: number };
  'session.revoked': { reason: 'logout' | 'revoked' | 'password_changed' | 'suspended' | 'token_expired' };
}
export type RealtimeEventName = keyof RealtimeEvents;
export interface RealtimeEnvelope<E extends RealtimeEventName> {
  type: E;
  occurredAt: string;
  data: RealtimeEvents[E];
}

/** The subset of a socket.io-client `Socket` this module uses. */
export interface SocketLike {
  on(event: string, listener: (...args: any[]) => void): unknown;
  off(event: string, listener?: (...args: any[]) => void): unknown;
  connect(): unknown;
  disconnect(): unknown;
  readonly connected: boolean;
}
/** socket.io-client's `io`, passed in by the app so this package has no socket.io dependency. */
export type IoFactory = (uri: string, options: Record<string, unknown>) => SocketLike;

export interface RealtimeOptions {
  io: IoFactory;
  /** API origin; the namespace `/realtime` is appended. */
  baseUrl: string;
  /** Web: `true` so the session cookie is sent. */
  withCredentials?: boolean;
  /** Native: returns the current access token. Read again on every (re)connect. */
  getAccessToken?: () => Promise<string | null> | string | null;
  /** Called after a reconnect, so the app can refetch what it may have missed (delivery is at most once). */
  onReconnect?: () => void;
  /** Called when the handshake is refused (`connect_error` with `UNAUTHORIZED`). */
  onUnauthorized?: () => void;
  /**
   * Socket.IO transports, in order. Default `['websocket', 'polling']`. Native currently uses
   * `['polling']`: React Native's WebSocket sends an `Origin` header, which the API refuses for
   * origins outside CORS_ORIGINS even with a bearer token (FRONTEND_API_GAPS G-15).
   */
  transports?: ('websocket' | 'polling')[];
}

export interface RealtimeClient {
  connect(): void;
  disconnect(): void;
  /** Subscribes to one event; returns the unsubscribe function (call it on unmount). */
  on<E extends RealtimeEventName>(event: E, handler: (data: RealtimeEvents[E], envelope: RealtimeEnvelope<E>) => void): () => void;
}

export function createRealtime(options: RealtimeOptions): RealtimeClient {
  const { getAccessToken } = options;
  const socket = options.io(`${options.baseUrl.replace(/\/+$/, '')}/realtime`, {
    autoConnect: false,
    transports: options.transports ?? ['websocket', 'polling'],
    upgrade: (options.transports ?? ['websocket', 'polling']).includes('websocket'),
    withCredentials: options.withCredentials ?? false,
    ...(getAccessToken
      ? {
          auth: (cb: (data: Record<string, unknown>) => void) => {
            void Promise.resolve(getAccessToken()).then((token) => cb(token ? { token } : {}));
          },
        }
      : {}),
  });
  let connectedOnce = false;
  socket.on('connect', () => {
    if (connectedOnce) options.onReconnect?.();
    connectedOnce = true;
  });
  socket.on('connect_error', (err: { data?: { code?: string } }) => {
    if (err?.data?.code === 'UNAUTHORIZED') options.onUnauthorized?.();
  });

  return {
    connect: () => void socket.connect(),
    disconnect: () => void socket.disconnect(),
    on(event, handler) {
      const listener = (envelope: RealtimeEnvelope<typeof event>) => handler(envelope.data, envelope);
      socket.on(event, listener);
      return () => void socket.off(event, listener);
    },
  };
}

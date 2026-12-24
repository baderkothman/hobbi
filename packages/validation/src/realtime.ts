import { z } from 'zod';
import { Timestamp, Uuid } from './common/primitives.js';
import { MessageView } from './messaging.js';
import { NotificationView } from './notifications.js';

/**
 * Socket.IO contracts (WEBSOCKET_EVENTS.md). Realtime only delivers: every write goes through
 * REST. The server validates each `data` against these schemas before emitting it.
 */

/** Namespace on the API host; the Socket.IO path is the default `/socket.io`. */
export const REALTIME_NAMESPACE = '/realtime';

// --------------------------------------------------------- client → server

/** `ping` is the only client event; its acknowledgement carries the server time. */
export const PingRequest = z.strictObject({});
export type PingRequest = z.infer<typeof PingRequest>;
export const PingAck = z.object({ serverTime: Timestamp });
export type PingAck = z.infer<typeof PingAck>;

export const RealtimeErrorCode = z.enum(['UNKNOWN_EVENT', 'INVALID_PAYLOAD', 'RATE_LIMITED']);
export type RealtimeErrorCode = z.infer<typeof RealtimeErrorCode>;
/** Acknowledgement of a refused client event. Refused events count towards a disconnect. */
export const RealtimeErrorAck = z.object({ error: z.object({ code: RealtimeErrorCode }) });
export type RealtimeErrorAck = z.infer<typeof RealtimeErrorAck>;

/** `connect_error` data when the handshake is refused. */
export const HandshakeErrorData = z.object({ code: z.literal('UNAUTHORIZED') });

// --------------------------------------------------------- server → client

export const MessageCreatedData = z.object({ conversationId: Uuid, message: MessageView });
export type MessageCreatedData = z.infer<typeof MessageCreatedData>;

/** A message was removed by Hobbi (Q-38): replace it with a placeholder. */
export const MessageRemovedData = z.object({ conversationId: Uuid, messageId: Uuid });
export type MessageRemovedData = z.infer<typeof MessageRemovedData>;

export const ConversationReadData = z.object({
  conversationId: Uuid,
  reader: z.union([z.strictObject({ userId: Uuid }), z.strictObject({ clubId: Uuid })]),
  lastReadMessageId: Uuid,
  readAt: Timestamp,
});
export type ConversationReadData = z.infer<typeof ConversationReadData>;

export const ConversationUpdatedData = z.object({
  conversationId: Uuid,
  asClubId: Uuid.nullable(),
  muted: z.boolean(),
  unreadCount: z.int(),
});
export type ConversationUpdatedData = z.infer<typeof ConversationUpdatedData>;

export const NotificationCreatedData = z.object({ notification: NotificationView });
export type NotificationCreatedData = z.infer<typeof NotificationCreatedData>;

/** Your own counts (with `notifications`), or one club inbox's (with `clubId`, without `notifications`). */
export const UnreadCountsData = z.union([
  z.strictObject({ notifications: z.int(), conversations: z.int() }),
  z.strictObject({ clubId: Uuid, conversations: z.int() }),
]);
export type UnreadCountsData = z.infer<typeof UnreadCountsData>;

export const SessionRevokedReason = z.enum(['logout', 'revoked', 'password_changed', 'suspended', 'token_expired']);
export type SessionRevokedReason = z.infer<typeof SessionRevokedReason>;
export const SessionRevokedData = z.object({ reason: SessionRevokedReason });
export type SessionRevokedData = z.infer<typeof SessionRevokedData>;

/** Every server event and the schema of its `data`. */
export const ServerEvents = {
  'message.created': MessageCreatedData,
  'message.removed': MessageRemovedData,
  'conversation.read': ConversationReadData,
  'conversation.updated': ConversationUpdatedData,
  'notification.created': NotificationCreatedData,
  'unread.counts': UnreadCountsData,
  'session.revoked': SessionRevokedData,
} as const;
export type ServerEventName = keyof typeof ServerEvents;
export type ServerEventData<E extends ServerEventName> = z.infer<(typeof ServerEvents)[E]>;

/** The envelope of every server event. */
export interface ServerEnvelope<E extends ServerEventName = ServerEventName> {
  type: E;
  occurredAt: string;
  data: ServerEventData<E>;
}

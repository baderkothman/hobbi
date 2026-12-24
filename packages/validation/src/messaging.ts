import { z } from 'zod';
import { ClubSummary } from './activities.js';
import { paged, PageQuery } from './common/pagination.js';
import { Timestamp, Uuid } from './common/primitives.js';
import { PersonSummary } from './social.js';

// ---------------------------------------------------------------- messages

const EXAMPLE_CONVERSATION_ID = '6c4e2a8f-1b3d-4f5a-9c7e-2d4f6a8b0c12';
const EXAMPLE_PERSON = { id: '0b8f9a2e-5c1d-4e3f-8a7b-000000000011', displayName: 'Alex', username: 'alex.explores', avatar: null } as const;
const EXAMPLE_CLUB = { id: '5d2e8c1a-9b7f-4e3d-8c2b-1a0f9e8d7c61', slug: 'boulder-buda', name: 'Boulder Buda', verified: true } as const;

/** BR-MSG-4: plain text, 1 to 4000 characters, never rendered as HTML. Blank text is refused. */
export const MessageBody = z
  .string()
  .min(1)
  .max(4000)
  .refine((text) => text.trim().length > 0, { message: 'The message is empty' })
  .meta({ description: 'Plain text, 1 to 4000 characters; never rendered as HTML (BR-MSG-4)' });

/** Chosen by the client, unique per sender: a retried send returns the first message (BR-MSG-4). */
export const ClientMessageId = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[\x21-\x7e]+$/, 'Printable ASCII without spaces')
  .meta({ description: 'Your id for this message (a UUID is recommended). Sending again with the same id returns the first message.' });

/**
 * Who wrote a message. A message sent as a club names the club only, never which staff member
 * wrote it. `userId` of an anonymized account still identifies the message's side; its profile
 * is gone (Q-09).
 */
export const MessageSender = z
  .object({
    type: z.enum(['person', 'club']),
    userId: Uuid.nullable().meta({ description: 'Set when a person wrote it' }),
    clubId: Uuid.nullable().meta({ description: 'Set when it was sent as a club' }),
  })
  .meta({ id: 'MessageSender' });
export type MessageSender = z.infer<typeof MessageSender>;

const EXAMPLE_MESSAGE = {
  id: '7d5f3b9a-2c4e-4a6b-8d0f-3e5a7c9b1d23',
  conversationId: EXAMPLE_CONVERSATION_ID,
  sender: { type: 'person', userId: EXAMPLE_PERSON.id, clubId: null },
  mine: true,
  kind: 'text',
  body: 'Is there parking near the gym?',
  removed: false,
  clientMessageId: 'c0a8f3e2-5b7d-4c1e-9a3f-6b8d0e2f4a61',
  createdAt: '2027-01-12T10:00:00Z',
} as const;

export const MessageView = z
  .object({
    id: Uuid,
    conversationId: Uuid,
    sender: MessageSender,
    mine: z.boolean().meta({ description: 'Sent by you, or by your club when you read as the club' }),
    kind: z.enum(['text', 'broadcast', 'system']).meta({ description: '`broadcast`: one copy of a message the club sent to an activity’s participants (BR-MSG-6)' }),
    body: z.string().meta({ description: 'Empty when the message was removed' }),
    removed: z.boolean().meta({ description: 'Removed by Hobbi after a report (Q-38): show a placeholder' }),
    clientMessageId: z.string().nullable().meta({ description: 'Only on your own side’s messages' }),
    createdAt: Timestamp,
  })
  .meta({ id: 'MessageView', examples: [EXAMPLE_MESSAGE] });
export type MessageView = z.infer<typeof MessageView>;

export const MessagePage = paged(MessageView, 'MessagePage', { examples: [{ data: [EXAMPLE_MESSAGE], page: { nextCursor: null, hasMore: false } }] });
export type MessagePage = z.infer<typeof MessagePage>;

export const SendMessageRequest = z
  .strictObject({ clientMessageId: ClientMessageId, body: MessageBody })
  .meta({ id: 'SendMessageRequest', examples: [{ clientMessageId: EXAMPLE_MESSAGE.clientMessageId, body: EXAMPLE_MESSAGE.body }] });
export type SendMessageRequest = z.infer<typeof SendMessageRequest>;

// ----------------------------------------------------------- conversations

/** The other side of a conversation. `person` is null when that account is unavailable to you (blocked, suspended or deleted). */
export const ConversationCounterpart = z
  .object({
    type: z.enum(['person', 'club']),
    person: PersonSummary.nullable().meta({ description: 'For `person`: null when the account is unavailable to you; show a placeholder' }),
    club: ClubSummary.nullable(),
  })
  .meta({ id: 'ConversationCounterpart' });
export type ConversationCounterpart = z.infer<typeof ConversationCounterpart>;

const EXAMPLE_CONVERSATION = {
  id: EXAMPLE_CONVERSATION_ID,
  kind: 'user_club',
  asClubId: null,
  counterpart: { type: 'club', person: null, club: EXAMPLE_CLUB },
  lastMessage: EXAMPLE_MESSAGE,
  unreadCount: 0,
  muted: false,
  canSend: true,
  counterpartRead: { lastReadMessageId: EXAMPLE_MESSAGE.id, readAt: '2027-01-12T10:05:00Z' },
  createdAt: '2027-01-12T09:59:00Z',
  lastMessageAt: '2027-01-12T10:00:00Z',
} as const;

export const ConversationView = z
  .object({
    id: Uuid,
    kind: z.enum(['user_user', 'user_club']),
    asClubId: Uuid.nullable().meta({ description: 'The club you read this conversation as, or null when you read it as yourself' }),
    counterpart: ConversationCounterpart,
    lastMessage: MessageView.nullable(),
    unreadCount: z.int().meta({ description: 'Messages from the other side after your read position (BR-MSG-5)' }),
    muted: z.boolean().meta({ description: 'Muted for your side: unread still counts, no push or notification (BR-MSG-7)' }),
    canSend: z.boolean().meta({ description: 'False when the thread is read-only: a block between you, or the other account is unavailable (BR-MSG-3)' }),
    counterpartRead: z
      .object({ lastReadMessageId: Uuid.nullable(), readAt: Timestamp.nullable() })
      .meta({ description: 'How far the other side has read (read indicators)' }),
    createdAt: Timestamp,
    lastMessageAt: Timestamp.nullable(),
  })
  .meta({ id: 'ConversationView', examples: [EXAMPLE_CONVERSATION] });
export type ConversationView = z.infer<typeof ConversationView>;

export const ConversationPage = paged(ConversationView, 'ConversationPage', {
  examples: [{ data: [EXAMPLE_CONVERSATION], page: { nextCursor: null, hasMore: false } }],
});
export type ConversationPage = z.infer<typeof ConversationPage>;

/** Explorer → explorer (`userId`), explorer → club (`clubId`), or a club's staff → explorer (`userId` with `asClubId`). */
export const OpenConversationRequest = z
  .strictObject({
    userId: Uuid.optional().meta({ description: 'The explorer to talk to' }),
    clubId: Uuid.optional().meta({ description: 'The club to talk to' }),
    asClubId: Uuid.optional().meta({ description: 'Open it as this club (staff with `messaging`); only with `userId`' }),
  })
  .refine((v) => (v.userId === undefined) !== (v.clubId === undefined), { message: 'Give exactly one of userId and clubId', path: ['userId'] })
  .refine((v) => v.asClubId === undefined || v.userId !== undefined, { message: 'asClubId goes with userId', path: ['asClubId'] })
  .meta({ id: 'OpenConversationRequest', examples: [{ clubId: EXAMPLE_CLUB.id }, { userId: EXAMPLE_PERSON.id }] });
export type OpenConversationRequest = z.infer<typeof OpenConversationRequest>;

export const AsClubQuery = z.object({
  asClubId: Uuid.optional().meta({ description: 'Read the club’s inbox instead of your own (staff with `messaging`)' }),
});
export type AsClubQuery = z.infer<typeof AsClubQuery>;

export const ConversationsQuery = PageQuery.extend(AsClubQuery.shape);
export type ConversationsQuery = z.infer<typeof ConversationsQuery>;

export const UnreadCount = z
  .object({
    conversations: z.int().meta({ description: 'Conversations with at least one unread message' }),
    messages: z.int().meta({ description: 'Unread messages in all of them' }),
    clubId: Uuid.nullable().meta({ description: 'The club inbox counted, or null for your own' }),
  })
  .meta({ id: 'UnreadCount', examples: [{ conversations: 2, messages: 5, clubId: null }] });
export type UnreadCount = z.infer<typeof UnreadCount>;

export const MarkReadRequest = z
  .strictObject({
    lastReadMessageId: Uuid.optional().meta({ description: 'Read up to this message; omit to read everything. Never moves backwards (BR-MSG-5).' }),
  })
  .meta({ id: 'MarkReadRequest', examples: [{ lastReadMessageId: EXAMPLE_MESSAGE.id }] });
export type MarkReadRequest = z.infer<typeof MarkReadRequest>;

export const ReadState = z
  .object({ conversationId: Uuid, lastReadMessageId: Uuid.nullable(), readAt: Timestamp.nullable(), unreadCount: z.int() })
  .meta({
    id: 'ReadState',
    examples: [{ conversationId: EXAMPLE_CONVERSATION_ID, lastReadMessageId: EXAMPLE_MESSAGE.id, readAt: '2027-01-12T10:05:00Z', unreadCount: 0 }],
  });
export type ReadState = z.infer<typeof ReadState>;

// --------------------------------------------------------------- broadcasts

/** BR-MSG-6: to every approved participant of the activity, or of one of its sessions. */
export const BroadcastRequest = z
  .strictObject({
    body: MessageBody,
    sessionId: Uuid.optional().meta({ description: 'Only this session’s participants; omit for the whole activity' }),
  })
  .meta({ id: 'BroadcastRequest', examples: [{ body: 'The wall is closed for cleaning on Friday; sessions move to the north room.' }] });
export type BroadcastRequest = z.infer<typeof BroadcastRequest>;

export const BroadcastReceipt = z
  .object({ id: Uuid, activityId: Uuid, sessionId: Uuid.nullable(), recipientCount: z.int(), createdAt: Timestamp })
  .meta({
    id: 'BroadcastReceipt',
    examples: [{ id: '8e6a4c2f-3d5b-4e7a-9f1c-4a6c8e0a2b34', activityId: '3e5a7c9b-1d2f-4a6b-8c0d-2e4f6a8b0c1d', sessionId: null, recipientCount: 14, createdAt: '2027-01-12T10:00:00Z' }],
  });
export type BroadcastReceipt = z.infer<typeof BroadcastReceipt>;

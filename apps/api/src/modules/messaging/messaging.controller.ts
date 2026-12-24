import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { Idempotent } from '@nestjs/idempotency';
import { ApiParam } from '@nestjs/swagger';
import {
  AsClubQuery,
  BroadcastReceipt,
  BroadcastRequest,
  ConversationPage,
  ConversationsQuery,
  ConversationView,
  MarkReadRequest,
  MessagePage,
  MessageView,
  OpenConversationRequest,
  PageQuery,
  ReadState,
  SendMessageRequest,
  UnreadCount,
  Uuid,
} from '@hobbi/validation';
import { ApiEndpoint } from '../../common/swagger/api-endpoint.decorator.js';
import { BroadcastRequest as BroadcastThrottle, MessageSend } from '../../common/throttling/throttling.module.js';
import type { Principal } from '../auth/principal.js';
import { MessagingPolicy } from './messaging.policy.js';
import { MessagingService } from './messaging.service.js';

const CONVERSATION = ApiParam({ name: 'conversationId', description: 'Conversation id', schema: { type: 'string', format: 'uuid' } });
const ACTIVITY = ApiParam({ name: 'activityId', description: 'Activity id', schema: { type: 'string', format: 'uuid' } });
const PARTICIPANT =
  'PARTICIPANT: the person in the conversation, or staff with `messaging` of the club in it (as the club). Anyone else gets 404.';
const NOT_FOUND = '`NOT_FOUND`: no such conversation, or you are not in it';
const REALTIME = ' Realtime clients receive it as Socket.IO events (WEBSOCKET_EVENTS.md).';

@Controller({ path: 'conversations' })
export class ConversationsController {
  constructor(private readonly messaging: MessagingService) {}

  @Post()
  @Can(MessagingPolicy, 'member')
  @ApiEndpoint({
    tag: 'Messaging',
    operationId: 'messaging.openConversation',
    summary: 'Open a conversation',
    description:
      'Returns the conversation with a person or a club, creating it if needed (BR-MSG-1): there is one per pair. Explorer to explorer needs the other person to be visible to you (no block either way, BR-SAF-1). Explorer to club needs an active club. A club starts one (`asClubId`) only with an explorer who follows it or has booked or queued for its activities (Q-35). A new conversation shows in inboxes once it has a message.',
    auth: 'required',
    access: 'Explorers as themselves; club accounts with `asClubId` (staff with `messaging`).',
    success: { status: 200, description: 'The conversation, existing or new', schema: ConversationView },
    errors: {
      403: '`FORBIDDEN`: not staff with `messaging`, or a club account without `asClubId`; `CANNOT_MESSAGE`: the explorer has no tie to the club (Q-35)',
      404: '`NOT_FOUND`: no such explorer or club, or a block between you',
      422: '`CANNOT_MESSAGE_SELF`',
    },
  })
  open(@CurrentUser() user: Principal, @Body({ schema: OpenConversationRequest }) body: OpenConversationRequest) {
    return this.messaging.open(user, body);
  }

  @Get()
  @Can(MessagingPolicy, 'member')
  @ApiEndpoint({
    tag: 'Messaging',
    operationId: 'messaging.listConversations',
    summary: 'List conversations',
    description:
      'Your inbox, or a club’s with `asClubId`, most recent first, with each conversation’s unread count (BR-MSG-5), mute state and last message. A person you can no longer see (a block, a suspended or deleted account) shows as `person: null`, and the thread is read-only (`canSend: false`, BR-MSG-3).',
    auth: 'required',
    access: 'Explorers (own inbox); staff with `messaging` (`asClubId`).',
    success: { status: 200, description: 'A page of conversations', schema: ConversationPage },
  })
  list(@CurrentUser() user: Principal, @Query({ schema: ConversationsQuery }) query: ConversationsQuery) {
    return this.messaging.list(user, query);
  }

  @Get('unread-count')
  @Can(MessagingPolicy, 'member')
  @ApiEndpoint({
    tag: 'Messaging',
    operationId: 'messaging.getUnreadCount',
    summary: 'Count unread messages',
    description: 'Unread conversations and messages in your inbox, or a club’s with `asClubId`. Muted conversations still count (BR-MSG-7).',
    auth: 'required',
    access: 'Explorers (own inbox); staff with `messaging` (`asClubId`).',
    success: { status: 200, description: 'The counts', schema: UnreadCount },
  })
  unreadCount(@CurrentUser() user: Principal, @Query({ schema: AsClubQuery }) query: AsClubQuery) {
    return this.messaging.unreadCount(user, query.asClubId);
  }

  @Get(':conversationId')
  @Can(MessagingPolicy, 'member')
  @CONVERSATION
  @ApiEndpoint({
    tag: 'Messaging',
    operationId: 'messaging.getConversation',
    summary: 'View a conversation',
    description: 'One conversation as your side sees it, with how far the other side has read (read indicators).',
    auth: 'required',
    access: PARTICIPANT,
    success: { status: 200, description: 'The conversation', schema: ConversationView },
    errors: { 404: NOT_FOUND },
  })
  get(@CurrentUser() user: Principal, @Param('conversationId', { schema: Uuid }) conversationId: string) {
    return this.messaging.get(user, conversationId);
  }

  @Get(':conversationId/messages')
  @Can(MessagingPolicy, 'member')
  @CONVERSATION
  @ApiEndpoint({
    tag: 'Messaging',
    operationId: 'messaging.listMessages',
    summary: 'List messages',
    description:
      'Newest first, by `(createdAt, id)`. After a reconnect, clients read the first page again to catch up: realtime delivery is at most once. A message sent as a club names the club, never the staff member.',
    auth: 'required',
    access: PARTICIPANT,
    success: { status: 200, description: 'A page of messages', schema: MessagePage },
    errors: { 404: NOT_FOUND },
  })
  messages(
    @CurrentUser() user: Principal,
    @Param('conversationId', { schema: Uuid }) conversationId: string,
    @Query({ schema: PageQuery }) query: PageQuery,
  ) {
    return this.messaging.messages(user, conversationId, query);
  }

  @Post(':conversationId/messages')
  @Can(MessagingPolicy, 'member')
  @MessageSend()
  @CONVERSATION
  @ApiEndpoint({
    tag: 'Messaging',
    operationId: 'messaging.sendMessage',
    summary: 'Send a message',
    description:
      'Plain text, 1 to 4000 characters (BR-MSG-4). Idempotent per `clientMessageId`: sending the same id and text again returns the first message. Staff send as the club (BR-MSG-2). The other side gets a `message.received` notification unless it muted the conversation (BR-MSG-7); while one is unread, further messages add none (Q-36). Notifications never contain the text. Limited per account per minute.' +
      REALTIME,
    auth: 'required',
    access: PARTICIPANT,
    success: { status: 201, description: 'The message', schema: MessageView },
    errors: {
      403: '`CANNOT_MESSAGE`: the thread is read-only (a block between you, or the other side is unavailable; BR-MSG-3)',
      404: NOT_FOUND,
      422: '`CLIENT_MESSAGE_ID_REUSED`: that id was used for a different message',
      429: '`RATE_LIMITED`: too many messages; see `Retry-After`',
    },
  })
  send(
    @CurrentUser() user: Principal,
    @Param('conversationId', { schema: Uuid }) conversationId: string,
    @Body({ schema: SendMessageRequest }) body: SendMessageRequest,
  ) {
    return this.messaging.send(user, conversationId, body);
  }

  @Post(':conversationId/read')
  @Can(MessagingPolicy, 'member')
  @CONVERSATION
  @ApiEndpoint({
    tag: 'Messaging',
    operationId: 'messaging.markConversationRead',
    summary: 'Mark a conversation read',
    description:
      'Moves your side’s read position to `lastReadMessageId`, or to the latest message. It never moves backwards (BR-MSG-5). Your message notifications for this conversation are marked read too. The other side receives `conversation.read`.',
    auth: 'required',
    access: PARTICIPANT,
    success: { status: 200, description: 'Your read position', schema: ReadState },
    errors: { 404: `${NOT_FOUND}; or no such message in it` },
  })
  markRead(
    @CurrentUser() user: Principal,
    @Param('conversationId', { schema: Uuid }) conversationId: string,
    @Body({ schema: MarkReadRequest }) body: MarkReadRequest,
  ) {
    return this.messaging.markRead(user, conversationId, body);
  }

  @Put(':conversationId/mute')
  @Can(MessagingPolicy, 'member')
  @CONVERSATION
  @ApiEndpoint({
    tag: 'Messaging',
    operationId: 'messaging.muteConversation',
    summary: 'Mute a conversation',
    description: 'Idempotent. Unread still counts; no push or notification (BR-MSG-7). A club’s mute applies to all its staff (BR-MSG-2).',
    auth: 'required',
    access: PARTICIPANT,
    success: { status: 200, description: 'The conversation', schema: ConversationView },
    errors: { 404: NOT_FOUND },
  })
  mute(@CurrentUser() user: Principal, @Param('conversationId', { schema: Uuid }) conversationId: string) {
    return this.messaging.setMuted(user, conversationId, true);
  }

  @Delete(':conversationId/mute')
  @Can(MessagingPolicy, 'member')
  @CONVERSATION
  @ApiEndpoint({
    tag: 'Messaging',
    operationId: 'messaging.unmuteConversation',
    summary: 'Unmute a conversation',
    description: 'Idempotent.',
    auth: 'required',
    access: PARTICIPANT,
    success: { status: 204, description: 'Unmuted' },
    errors: { 404: NOT_FOUND },
  })
  async unmute(@CurrentUser() user: Principal, @Param('conversationId', { schema: Uuid }) conversationId: string): Promise<void> {
    await this.messaging.setMuted(user, conversationId, false);
  }
}

@Controller({ path: 'activities/:activityId/broadcasts' })
export class BroadcastsController {
  constructor(private readonly messaging: MessagingService) {}

  @Post()
  @Can(MessagingPolicy, 'clubAccount')
  @Idempotent()
  @BroadcastThrottle()
  @ACTIVITY
  @ApiEndpoint({
    tag: 'Messaging',
    operationId: 'messaging.broadcastToParticipants',
    summary: 'Message the participants',
    description:
      'Sends one message, as the club, to every approved participant of the activity, or of one session (`sessionId`) (BR-MSG-6). Each copy lands in the participant’s conversation with the club, which is created if needed. The activity’s sessions count when not cancelled and ended less than 7 days ago. Participants who muted the club conversation get the message without a push. Limited per account per hour.' +
      REALTIME,
    auth: 'required',
    access: 'Staff with `messaging` of the activity’s club.',
    idempotencyKey: true,
    success: { status: 201, description: 'How many participants it reached', schema: BroadcastReceipt },
    errors: {
      404: '`NOT_FOUND`: no such activity, or no such session of it',
      409: '`SESSION_INVALID_STATE`: the session is cancelled or ended more than 7 days ago',
    },
  })
  broadcast(
    @CurrentUser() user: Principal,
    @Param('activityId', { schema: Uuid }) activityId: string,
    @Body({ schema: BroadcastRequest }) body: BroadcastRequest,
  ) {
    return this.messaging.broadcast(user, activityId, body);
  }
}

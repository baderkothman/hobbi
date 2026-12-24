import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import type {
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
  PersonSummary,
  ReadState,
  SendMessageRequest,
  UnreadCount,
} from '@hobbi/validation';
import { ProblemException } from '../../common/http/problem.exception.js';
import { Cursors } from '../../common/pagination/cursor.js';
import { DRIZZLE, type Database, type DbExecutor, type Transaction } from '../../database/database.module.js';
import type { Principal } from '../auth/principal.js';
import { ClubAccess, hasPermission } from '../clubs/club-access.service.js';
import { MediaService } from '../media/media.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { inboxRoom, RealtimeService, userRoom } from '../realtime/realtime.service.js';
import { lockPair, visiblePerson } from '../social/blocks.service.js';
import { inboxCounts, unreadOf } from './unread.js';

/** Which side of a conversation the caller acts for: themselves, or a club's shared inbox (BR-MSG-2). */
export type Side = { kind: 'user'; userId: string } | { kind: 'club'; clubId: string };

/** BR-MSG-6 and BR-ATT-3 alike: participants can be messaged until 7 days after their session ends. */
const BROADCAST_AFTER_END = '7 days';

const cannotMessage = (detail: string) =>
  new ProblemException({ status: HttpStatus.FORBIDDEN, code: 'CANNOT_MESSAGE', title: 'You cannot message here', detail });
const notFound = () => ProblemException.notFound('No such conversation.');

const iso = (ms: number | null | undefined) => (ms === null || ms === undefined ? null : new Date(ms).toISOString());
const ms = (column: string) => sql.raw(`(extract(epoch FROM ${column}) * 1000)::float8`);

/** Columns of a message, prefixed, for `toMessage()`. */
const messageColumns = (m: string, prefix: string) =>
  sql.raw(
    `${m}.id AS ${prefix}id, ${m}.conversation_id AS ${prefix}conversation_id, ${m}.sender_user_id AS ${prefix}sender_user_id, ` +
      `${m}.sender_club_id AS ${prefix}sender_club_id, ${m}.client_message_id AS ${prefix}client_message_id, ${m}.body AS ${prefix}body, ` +
      `${m}.kind AS ${prefix}kind, (${m}.removed_at IS NOT NULL) AS ${prefix}removed, ` +
      `(extract(epoch FROM ${m}.created_at) * 1000)::float8 AS ${prefix}created_ms`,
  );

interface MessageRow {
  id: string;
  conversation_id: string;
  sender_user_id: string | null;
  sender_club_id: string | null;
  client_message_id: string | null;
  body: string;
  kind: 'text' | 'broadcast' | 'system';
  removed: boolean;
  created_ms: number;
}

function pick(row: Record<string, unknown>, prefix: string): MessageRow | null {
  if (!row[`${prefix}id`]) return null;
  const out: Record<string, unknown> = {};
  for (const key of ['id', 'conversation_id', 'sender_user_id', 'sender_club_id', 'client_message_id', 'body', 'kind', 'removed', 'created_ms']) out[key] = row[`${prefix}${key}`];
  return out as unknown as MessageRow;
}

/** A message as `side` sees it. A club's message never names the staff member who wrote it; a removed one shows no text (Q-38). */
export function toMessage(row: MessageRow, side: Side): MessageView {
  const mine = side.kind === 'user' ? row.sender_club_id === null && row.sender_user_id === side.userId : row.sender_club_id === side.clubId;
  return {
    id: row.id,
    conversationId: row.conversation_id,
    sender: row.sender_club_id
      ? { type: 'club', userId: null, clubId: row.sender_club_id }
      : { type: 'person', userId: row.sender_user_id, clubId: null },
    mine,
    kind: row.kind,
    body: row.removed ? '' : row.body,
    removed: Boolean(row.removed),
    clientMessageId: mine ? row.client_message_id : null,
    createdAt: new Date(row.created_ms).toISOString(),
  };
}

interface Access {
  conversationId: string;
  kind: 'user_user' | 'user_club';
  clubId: string | null;
  meId: string;
  side: Side;
  otherUserId: string | null;
}

interface ConversationRow extends Record<string, unknown> {
  id: string;
  kind: 'user_user' | 'user_club';
  at: string | null;
  created_ms: number;
  last_ms: number | null;
  muted: boolean;
  unread: number;
  other_user_id: string | null;
  other_club_id: string | null;
  other_read_id: string | null;
  other_read_ms: number | null;
  can_send: boolean;
}

/**
 * Direct messaging and broadcasts (BR-MSG-1..7, M8). Services own their transactions; realtime
 * events go out only after commit, and re-check who may receive them (BR-SAF-1).
 */
@Injectable()
export class MessagingService {
  private readonly logger = new Logger(MessagingService.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly clubAccess: ClubAccess,
    private readonly cursors: Cursors,
    private readonly media: MediaService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeService,
  ) {}

  // ----------------------------------------------------------------- sides

  /** Own inbox (explorers), or a club inbox (`asClubId`, staff with `messaging`). */
  async sideFor(user: Principal, asClubId: string | undefined): Promise<Side> {
    if (asClubId) {
      await this.clubAccess.require(user, asClubId, 'messaging');
      return { kind: 'club', clubId: asClubId };
    }
    if (user.accountType !== 'explorer') throw ProblemException.forbidden('Club accounts read a club’s inbox: pass asClubId.');
    return { kind: 'user', userId: user.id };
  }

  /**
   * PARTICIPANT (RBAC): the user in the conversation, or staff with `messaging` of the club in it.
   * Anyone else gets 404, so conversation ids reveal nothing.
   */
  private async access(user: Principal, conversationId: string, executor: DbExecutor = this.db): Promise<Access> {
    const { rows } = await executor.execute<{ id: string; kind: Access['kind']; club_id: string | null; pid: string; user_id: string | null; p_club_id: string | null }>(sql`
      SELECT c.id, c.kind, c.club_id, p.id AS pid, p.user_id, p.club_id AS p_club_id
      FROM conversations c JOIN conversation_participants p ON p.conversation_id = c.id
      WHERE c.id = ${conversationId}::uuid`);
    if (rows.length === 0) throw notFound();
    const conversation = rows[0]!;
    let me = rows.find((r) => r.user_id === user.id);
    let side: Side;
    if (me) {
      side = { kind: 'user', userId: user.id };
    } else if (conversation.club_id && user.accountType === 'club') {
      me = rows.find((r) => r.p_club_id === conversation.club_id);
      const staff = me ? await this.clubAccess.membership(conversation.club_id, user.id) : null;
      if (!me || !staff) throw notFound();
      if (!hasPermission(staff, 'messaging')) throw ProblemException.forbidden('This needs the "messaging" permission.');
      side = { kind: 'club', clubId: conversation.club_id };
    } else {
      throw notFound();
    }
    const other = rows.find((r) => r.pid !== me.pid);
    return { conversationId, kind: conversation.kind, clubId: conversation.club_id, meId: me.pid, side, otherUserId: other?.user_id ?? null };
  }

  /** Whether `side` may write to the other participant `o` (alias): blocks apply between people only (Q-34). */
  private sendable(side: Side): SQL {
    if (side.kind === 'club') {
      // A suspended club keeps reading its inbox but cannot write (it is hidden from everyone else).
      return sql`EXISTS (SELECT 1 FROM clubs sk WHERE sk.id = ${side.clubId}::uuid AND sk.status = 'active' AND sk.deleted_at IS NULL)
        AND EXISTS (SELECT 1 FROM users su WHERE su.id = o.user_id AND su.status = 'active' AND su.account_type = 'explorer')`;
    }
    return sql`CASE WHEN o.user_id IS NOT NULL THEN ${visiblePerson(sql`o.user_id`, side.userId)}
      ELSE EXISTS (SELECT 1 FROM clubs sk WHERE sk.id = o.club_id AND sk.status = 'active' AND sk.deleted_at IS NULL) END`;
  }

  private async canSend(access: Access, executor: DbExecutor): Promise<boolean> {
    const { rows } = await executor.execute<{ ok: boolean }>(sql`
      SELECT coalesce(${this.sendable(access.side)}, false) AS ok
      FROM conversation_participants o WHERE o.conversation_id = ${access.conversationId}::uuid AND o.id <> ${access.meId}::uuid`);
    return rows[0]?.ok ?? false;
  }

  // ---------------------------------------------------------------- readers

  private async views(side: Side, where: SQL, limit: number): Promise<ConversationRow[]> {
    const meCondition = side.kind === 'user' ? sql`me.user_id = ${side.userId}::uuid` : sql`me.club_id = ${side.clubId}::uuid`;
    const { rows } = await this.db.execute<ConversationRow>(sql`
      SELECT c.id, c.kind, c.last_message_at::text AS at, ${ms('c.created_at')} AS created_ms, ${ms('c.last_message_at')} AS last_ms,
             me.muted, ${unreadOf('me')} AS unread,
             o.user_id AS other_user_id, o.club_id AS other_club_id, o.last_read_message_id AS other_read_id, ${ms('o.last_read_at')} AS other_read_ms,
             coalesce(${this.sendable(side)}, false) AS can_send,
             lm.*
      FROM conversation_participants me
      JOIN conversations c ON c.id = me.conversation_id
      LEFT JOIN conversation_participants o ON o.conversation_id = c.id AND o.id <> me.id
      LEFT JOIN LATERAL (
        SELECT ${messageColumns('m', 'lm_')} FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1
      ) lm ON true
      WHERE ${meCondition} AND ${where}
      ORDER BY c.last_message_at DESC NULLS LAST, c.id DESC
      LIMIT ${limit}`);
    return rows;
  }

  /** Counterparts: a person only while visible to this side (else null: a placeholder), a club always. */
  private async toViews(side: Side, rows: ConversationRow[]): Promise<ConversationView[]> {
    const personIds = [...new Set(rows.filter((r) => r.other_user_id && r.can_send).map((r) => r.other_user_id!))];
    const clubIds = [...new Set(rows.map((r) => r.other_club_id).filter((id): id is string => Boolean(id)))];
    const people = new Map<string, PersonSummary>();
    if (personIds.length) {
      const { rows: profiles } = await this.db.execute<{ id: string; display_name: string; username: string | null; avatar_media_id: string | null }>(sql`
        SELECT p.user_id AS id, p.display_name, p.username, p.avatar_media_id FROM user_profiles p
        WHERE p.user_id IN (${sql.join(personIds.map((id) => sql`${id}::uuid`), sql`, `)})`);
      const avatars = await this.media.publicImages(profiles.map((p) => p.avatar_media_id));
      for (const p of profiles) {
        people.set(p.id, { id: p.id, displayName: p.display_name, username: p.username, avatar: (p.avatar_media_id && avatars.get(p.avatar_media_id)) || null });
      }
    }
    const clubs = new Map<string, { id: string; slug: string; name: string; verified: boolean }>();
    if (clubIds.length) {
      const { rows: found } = await this.db.execute<{ id: string; slug: string; name: string; verified: boolean }>(sql`
        SELECT k.id, k.slug, k.name, k.verification_status = 'verified' AS verified FROM clubs k
        WHERE k.id IN (${sql.join(clubIds.map((id) => sql`${id}::uuid`), sql`, `)})`);
      for (const k of found) clubs.set(k.id, k);
    }
    return rows.map((r) => {
      const last = pick(r, 'lm_');
      return {
        id: r.id,
        kind: r.kind,
        asClubId: side.kind === 'club' ? side.clubId : null,
        counterpart: r.other_club_id
          ? { type: 'club', person: null, club: clubs.get(r.other_club_id) ?? null }
          : { type: 'person', person: (r.other_user_id && people.get(r.other_user_id)) || null, club: null },
        lastMessage: last ? toMessage(last, side) : null,
        unreadCount: r.unread,
        muted: r.muted,
        canSend: r.can_send,
        counterpartRead: { lastReadMessageId: r.other_read_id, readAt: iso(r.other_read_ms) },
        createdAt: new Date(r.created_ms).toISOString(),
        lastMessageAt: iso(r.last_ms),
      };
    });
  }

  private async viewOf(side: Side, conversationId: string): Promise<ConversationView> {
    const rows = await this.views(side, sql`c.id = ${conversationId}::uuid`, 1);
    if (rows.length === 0) throw notFound();
    return (await this.toViews(side, rows))[0]!;
  }

  /** The inbox, most recent first. Conversations appear once they have a message. */
  async list(user: Principal, query: ConversationsQuery): Promise<ConversationPage> {
    const side = await this.sideFor(user, query.asClubId);
    const scope = { inbox: side.kind === 'user' ? `u:${side.userId}` : `c:${side.clubId}` };
    const conditions: SQL[] = [sql`c.last_message_at IS NOT NULL`];
    if (query.cursor) {
      const after = this.cursors.decode<{ at: string; id: string }>(query.cursor, scope);
      conditions.push(sql`(c.last_message_at, c.id) < (${after.at}::timestamptz, ${after.id}::uuid)`);
    }
    const rows = await this.views(side, sql.join(conditions, sql` AND `), query.limit + 1);
    const hasMore = rows.length > query.limit;
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      data: await this.toViews(side, page),
      page: { hasMore, nextCursor: hasMore && last?.at ? this.cursors.encode({ at: last.at, id: last.id }, scope) : null },
    };
  }

  async unreadCount(user: Principal, asClubId: string | undefined): Promise<UnreadCount> {
    const side = await this.sideFor(user, asClubId);
    const counts = await inboxCounts(this.db, side.kind === 'user' ? { userId: side.userId } : { clubId: side.clubId });
    return { ...counts, clubId: side.kind === 'club' ? side.clubId : null };
  }

  async get(user: Principal, conversationId: string): Promise<ConversationView> {
    const access = await this.access(user, conversationId);
    return this.viewOf(access.side, conversationId);
  }

  /** Newest first. Read-only threads (BR-MSG-3) keep their history. */
  async messages(user: Principal, conversationId: string, query: PageQuery): Promise<MessagePage> {
    const access = await this.access(user, conversationId);
    const scope = { conversation: conversationId, side: access.meId };
    const conditions: SQL[] = [sql`m.conversation_id = ${conversationId}::uuid`];
    if (query.cursor) {
      const after = this.cursors.decode<{ at: string; id: string }>(query.cursor, scope);
      conditions.push(sql`(m.created_at, m.id) < (${after.at}::timestamptz, ${after.id}::uuid)`);
    }
    const { rows } = await this.db.execute<Record<string, unknown> & { at: string }>(sql`
      SELECT ${messageColumns('m', '')}, m.created_at::text AS at FROM messages m
      WHERE ${sql.join(conditions, sql` AND `)}
      ORDER BY m.created_at DESC, m.id DESC LIMIT ${query.limit + 1}`);
    const hasMore = rows.length > query.limit;
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      data: page.map((r) => toMessage(r as unknown as MessageRow, access.side)),
      page: { hasMore, nextCursor: hasMore && last ? this.cursors.encode({ at: last.at, id: last.id as string }, scope) : null },
    };
  }

  // ---------------------------------------------------------------- writers

  /**
   * BR-MSG-1: returns the existing conversation for the pair, or creates it.
   * - explorer → explorer: the other person must be visible (else 404: a blocked person looks absent);
   * - explorer → club: the club must be active;
   * - club → explorer (`asClubId`): only an explorer with a tie to the club (Q-35).
   */
  async open(user: Principal, request: OpenConversationRequest): Promise<ConversationView> {
    let key: string;
    let side: Side;
    let parties: { userId?: string; clubId?: string }[];
    let pair: [string, string] | null = null;
    if (request.clubId) {
      if (user.accountType !== 'explorer') throw ProblemException.forbidden('Only explorers start conversations with clubs.');
      const { club } = await this.clubAccess.require(user, request.clubId, 'public');
      if (club.status !== 'active') throw ProblemException.notFound('No such club.');
      key = `c:${request.clubId}:${user.id}`;
      side = { kind: 'user', userId: user.id };
      parties = [{ userId: user.id }, { clubId: request.clubId }];
    } else if (request.asClubId) {
      const { club } = await this.clubAccess.require(user, request.asClubId, 'messaging');
      if (club.status !== 'active') throw cannotMessage('A suspended club cannot start conversations.');
      const target = request.userId!;
      if (!(await this.activeExplorer(target))) throw ProblemException.notFound('No such explorer.');
      key = `c:${request.asClubId}:${target}`;
      side = { kind: 'club', clubId: request.asClubId };
      parties = [{ userId: target }, { clubId: request.asClubId }];
      const existing = await this.idByKey(this.db, key);
      if (existing) return this.viewOf(side, existing);
      if (!(await this.hasTie(request.asClubId, target))) {
        throw cannotMessage('A club can start a conversation only with explorers who follow it or have booked or joined a waitlist for one of its activities (Q-35).');
      }
    } else {
      if (user.accountType !== 'explorer') throw ProblemException.forbidden('Club accounts message as a club: pass asClubId.');
      const target = request.userId!;
      if (target === user.id) throw ProblemException.businessRule('CANNOT_MESSAGE_SELF', 'You cannot message yourself');
      const [low, high] = user.id < target ? [user.id, target] : [target, user.id];
      key = `u:${low}:${high}`;
      side = { kind: 'user', userId: user.id };
      parties = [{ userId: user.id }, { userId: target }];
      pair = [user.id, target];
    }
    const id = await this.db.transaction(async (tx) => {
      if (pair) {
        // Serialized with block(): a conversation cannot open across a block being written (BR-SAF-1).
        await lockPair(tx, pair[0], pair[1]);
        const { rows } = await tx.execute(sql`SELECT 1 WHERE ${visiblePerson(sql`${pair[1]}::uuid`, pair[0])}`);
        if (rows.length === 0) throw ProblemException.notFound('No such explorer.');
      }
      await tx.execute(sql`
        INSERT INTO conversations (kind, direct_key, club_id)
        VALUES (${pair ? 'user_user' : 'user_club'}::conversation_kind, ${key}, ${parties.find((p) => p.clubId)?.clubId ?? null}::uuid)
        ON CONFLICT (direct_key) DO NOTHING`);
      const conversationId = (await this.idByKey(tx, key))!;
      for (const party of parties) {
        await tx.execute(sql`
          INSERT INTO conversation_participants (conversation_id, user_id, club_id)
          VALUES (${conversationId}::uuid, ${party.userId ?? null}::uuid, ${party.clubId ?? null}::uuid)
          ON CONFLICT DO NOTHING`);
      }
      return conversationId;
    });
    return this.viewOf(side, id);
  }

  /**
   * BR-MSG-4: idempotent per `(sender, clientMessageId)`: the same id with the same text in the
   * same conversation returns the first message; anything else with that id is refused.
   * BR-MSG-3: a block between two people makes their thread read-only (403).
   */
  async send(user: Principal, conversationId: string, request: SendMessageRequest): Promise<MessageView> {
    const access = await this.access(user, conversationId);
    const replay = await this.findByClientId(user.id, request.clientMessageId);
    if (replay) return this.replayOf(replay, access, request);

    const result = await this.db.transaction(async (tx) => {
      if (access.kind === 'user_user' && access.otherUserId) await lockPair(tx, user.id, access.otherUserId);
      if (!(await this.canSend(access, tx))) {
        throw cannotMessage(
          access.kind === 'user_user'
            ? 'This conversation is read-only: one of you blocked the other, or the account is unavailable (BR-MSG-3).'
            : 'This conversation is read-only: the other side is unavailable.',
        );
      }
      const clubId = access.side.kind === 'club' ? access.side.clubId : null;
      const { rows } = await tx.execute<Record<string, unknown>>(sql`
        INSERT INTO messages (conversation_id, sender_user_id, sender_club_id, client_message_id, body, kind)
        VALUES (${conversationId}::uuid, ${user.id}::uuid, ${clubId}::uuid, ${request.clientMessageId}, ${request.body}, 'text')
        ON CONFLICT (sender_user_id, client_message_id) DO NOTHING
        RETURNING ${messageColumns('messages', '')}`);
      const row = rows[0] as unknown as MessageRow | undefined;
      if (!row) return null; // a concurrent retry with the same id won
      await tx.execute(sql`
        UPDATE conversations c SET last_message_at = m.created_at FROM messages m
        WHERE m.id = ${row.id}::uuid AND c.id = m.conversation_id AND (c.last_message_at IS NULL OR c.last_message_at < m.created_at)`);
      await this.notifyMessage(tx, row, access, user);
      return row;
    });
    if (!result) return this.replayOf((await this.findByClientId(user.id, request.clientMessageId))!, access, request);
    void this.deliver(conversationId, [result]).catch((error: unknown) => this.logDeliveryError(error));
    return toMessage(result, access.side);
  }

  /** BR-MSG-5: moves the caller's side's read position forwards only. */
  async markRead(user: Principal, conversationId: string, request: MarkReadRequest): Promise<ReadState> {
    const access = await this.access(user, conversationId);
    let target = request.lastReadMessageId;
    if (target) {
      const { rows } = await this.db.execute(sql`SELECT 1 FROM messages WHERE id = ${target}::uuid AND conversation_id = ${conversationId}::uuid`);
      if (rows.length === 0) throw ProblemException.notFound('No such message in this conversation.');
    } else {
      const { rows } = await this.db.execute<{ id: string }>(
        sql`SELECT id FROM messages WHERE conversation_id = ${conversationId}::uuid ORDER BY created_at DESC, id DESC LIMIT 1`,
      );
      target = rows[0]?.id;
    }
    let moved = false;
    if (target) {
      const { rows } = await this.db.execute(sql`
        UPDATE conversation_participants p SET last_read_message_id = t.id, last_read_at = now()
        FROM messages t
        WHERE p.id = ${access.meId}::uuid AND t.id = ${target}::uuid AND t.conversation_id = p.conversation_id
          AND (p.last_read_message_id IS NULL
            OR (t.created_at, t.id) > (SELECT r.created_at, r.id FROM messages r WHERE r.id = p.last_read_message_id))
        RETURNING p.id`);
      moved = rows.length > 0;
    }
    // The message notifications of this conversation are read too, for the caller.
    await this.db.execute(sql`
      UPDATE notifications SET read_at = now()
      WHERE recipient_user_id = ${user.id}::uuid AND type = 'message.received' AND read_at IS NULL AND data->>'conversationId' = ${conversationId}`);
    const state = await this.readState(access);
    if (moved && state.lastReadMessageId && state.readAt) {
      void this.announceRead(access, state.lastReadMessageId, state.readAt).catch((error: unknown) => this.logDeliveryError(error));
    } else {
      void this.realtime.pushUserCounts(user.id);
    }
    return state;
  }

  async setMuted(user: Principal, conversationId: string, muted: boolean): Promise<ConversationView> {
    const access = await this.access(user, conversationId);
    await this.db.execute(sql`UPDATE conversation_participants SET muted = ${muted} WHERE id = ${access.meId}::uuid`);
    const view = await this.viewOf(access.side, conversationId);
    this.realtime.emit(this.roomOf(access.side), 'conversation.updated', {
      conversationId,
      asClubId: view.asClubId,
      muted: view.muted,
      unreadCount: view.unreadCount,
    });
    return view;
  }

  /**
   * BR-MSG-6: one message in each approved participant's conversation with the club, created if
   * needed. Participants are those of one session, or of every session of the activity that is not
   * cancelled and ended less than 7 days ago. Muted conversations get the message without a push.
   */
  async broadcast(user: Principal, activityId: string, request: BroadcastRequest): Promise<BroadcastReceipt> {
    const { rows: found } = await this.db.execute<{ club_id: string; club_name: string }>(sql`
      SELECT a.club_id, k.name AS club_name FROM activities a JOIN clubs k ON k.id = a.club_id WHERE a.id = ${activityId}::uuid`);
    const activity = found[0];
    if (!activity) throw ProblemException.notFound('No such activity.');
    const { club } = await this.clubAccess.require(user, activity.club_id, 'messaging');
    if (club.status !== 'active') throw cannotMessage('A suspended club cannot broadcast.');
    if (request.sessionId) {
      const { rows } = await this.db.execute<{ open: boolean }>(sql`
        SELECT status <> 'cancelled' AND ends_at > now() - ${BROADCAST_AFTER_END}::interval AS open
        FROM activity_sessions WHERE id = ${request.sessionId}::uuid AND activity_id = ${activityId}::uuid`);
      if (!rows[0]) throw ProblemException.notFound('No such session of this activity.');
      if (!rows[0].open) {
        throw ProblemException.conflict('SESSION_INVALID_STATE', 'Session closed', 'Broadcasts go to sessions that are not cancelled, until 7 days after they end.');
      }
    }
    const clubId = activity.club_id;
    const sessionFilter = request.sessionId
      ? sql`s.id = ${request.sessionId}::uuid`
      : sql`s.activity_id = ${activityId}::uuid AND s.status <> 'cancelled' AND s.ends_at > now() - ${BROADCAST_AFTER_END}::interval`;

    const { receipt, messageRows } = await this.db.transaction(async (tx) => {
      const { rows: created } = await tx.execute<{ id: string; created_ms: number }>(sql`
        INSERT INTO message_broadcasts (club_id, activity_id, session_id, sender_user_id, body)
        VALUES (${clubId}::uuid, ${activityId}::uuid, ${request.sessionId ?? null}::uuid, ${user.id}::uuid, ${request.body})
        RETURNING id, ${ms('created_at')} AS created_ms`);
      const broadcast = created[0]!;
      await tx.execute(sql`
        CREATE TEMP TABLE broadcast_recipients ON COMMIT DROP AS
        SELECT DISTINCT b.explorer_id AS user_id, ${`c:${clubId}:`} || b.explorer_id::text AS direct_key
        FROM bookings b
        JOIN activity_sessions s ON s.id = b.session_id
        JOIN users u ON u.id = b.explorer_id AND u.status = 'active'
        WHERE b.status = 'approved' AND ${sessionFilter}`);
      await tx.execute(sql`
        INSERT INTO conversations (kind, direct_key, club_id)
        SELECT 'user_club', r.direct_key, ${clubId}::uuid FROM broadcast_recipients r
        ON CONFLICT (direct_key) DO NOTHING`);
      await tx.execute(sql`
        INSERT INTO conversation_participants (conversation_id, user_id)
        SELECT c.id, r.user_id FROM broadcast_recipients r JOIN conversations c ON c.direct_key = r.direct_key
        ON CONFLICT DO NOTHING`);
      await tx.execute(sql`
        INSERT INTO conversation_participants (conversation_id, club_id)
        SELECT c.id, ${clubId}::uuid FROM broadcast_recipients r JOIN conversations c ON c.direct_key = r.direct_key
        ON CONFLICT DO NOTHING`);
      const { rows: inserted } = await tx.execute<Record<string, unknown>>(sql`
        INSERT INTO messages (conversation_id, sender_user_id, sender_club_id, body, kind, broadcast_id)
        SELECT c.id, ${user.id}::uuid, ${clubId}::uuid, ${request.body}, 'broadcast', ${broadcast.id}::uuid
        FROM broadcast_recipients r JOIN conversations c ON c.direct_key = r.direct_key
        RETURNING ${messageColumns('messages', '')}`);
      await tx.execute(sql`
        UPDATE conversations c SET last_message_at = m.created_at
        FROM messages m WHERE m.broadcast_id = ${broadcast.id}::uuid AND c.id = m.conversation_id
          AND (c.last_message_at IS NULL OR c.last_message_at < m.created_at)`);
      await this.notifications.toEach(
        tx,
        sql`SELECT p.user_id, jsonb_build_object('conversationId', m.conversation_id, 'messageId', m.id, 'clubId', ${clubId}::text)
            FROM messages m JOIN conversation_participants p ON p.conversation_id = m.conversation_id AND p.user_id IS NOT NULL
            WHERE m.broadcast_id = ${broadcast.id}::uuid AND NOT p.muted AND ${this.noUnreadMessageNotification(sql`p.user_id`, sql`m.conversation_id`)}`,
        { type: 'message.received', title: activity.club_name, body: 'New message from the club' },
        user.id,
      );
      await tx.execute(sql`UPDATE message_broadcasts SET recipient_count = ${inserted.length} WHERE id = ${broadcast.id}::uuid`);
      return {
        receipt: {
          id: broadcast.id,
          activityId,
          sessionId: request.sessionId ?? null,
          recipientCount: inserted.length,
          createdAt: new Date(broadcast.created_ms).toISOString(),
        },
        messageRows: inserted as unknown as MessageRow[],
      };
    });
    void (async () => {
      for (const row of messageRows) await this.deliver(row.conversation_id, [row]);
    })().catch((error: unknown) => this.logDeliveryError(error));
    return receipt;
  }

  /**
   * Whether `viewer` may report the message (BR-SAF-2): anyone who can read its conversation,
   * blocks aside (history stays readable after a block, BR-MSG-3). `own`: their own side wrote it.
   */
  async reportable(messageId: string, viewer: Principal): Promise<'reportable' | 'own' | 'absent'> {
    const { rows } = await this.db.execute<{ conversation_id: string; sender_user_id: string | null; sender_club_id: string | null }>(
      sql`SELECT conversation_id, sender_user_id, sender_club_id FROM messages WHERE id = ${messageId}::uuid AND removed_at IS NULL`,
    );
    const row = rows[0];
    if (!row) return 'absent';
    let access: Access;
    try {
      access = await this.access(viewer, row.conversation_id);
    } catch (error) {
      if (error instanceof ProblemException) return 'absent';
      throw error;
    }
    const own =
      access.side.kind === 'user' ? row.sender_club_id === null && row.sender_user_id === viewer.id : row.sender_club_id === access.side.clubId;
    return own ? 'own' : 'reportable';
  }

  /**
   * Admin removal after a report (Q-38), inside the admin's transaction: the text stays in the
   * database for review but no participant sees it again. Null when there is no such message or
   * it was already removed.
   */
  async remove(tx: Transaction, messageId: string, adminUserId: string): Promise<{ conversationId: string; senderUserId: string | null; senderClubId: string | null } | null> {
    const { rows } = await tx.execute<{ conversation_id: string; sender_user_id: string | null; sender_club_id: string | null }>(sql`
      UPDATE messages SET removed_at = now(), removed_by = ${adminUserId}::uuid
      WHERE id = ${messageId}::uuid AND removed_at IS NULL
      RETURNING conversation_id, sender_user_id, sender_club_id`);
    const row = rows[0];
    return row ? { conversationId: row.conversation_id, senderUserId: row.sender_user_id, senderClubId: row.sender_club_id } : null;
  }

  /** After commit: `message.removed` to every participant of the conversation. */
  async announceRemoved(conversationId: string, messageId: string): Promise<void> {
    const { rows } = await this.db.execute<{ user_id: string | null; club_id: string | null }>(
      sql`SELECT user_id, club_id FROM conversation_participants WHERE conversation_id = ${conversationId}::uuid`,
    );
    const rooms = rows.map((p) => (p.user_id ? userRoom(p.user_id) : inboxRoom(p.club_id!)));
    this.realtime.emit(rooms, 'message.removed', { conversationId, messageId });
  }

  // ---------------------------------------------------------------- helpers

  private async idByKey(executor: DbExecutor, key: string): Promise<string | null> {
    const { rows } = await executor.execute<{ id: string }>(sql`SELECT id FROM conversations WHERE direct_key = ${key}`);
    return rows[0]?.id ?? null;
  }

  private async activeExplorer(userId: string): Promise<boolean> {
    const { rows } = await this.db.execute(sql`SELECT 1 FROM users WHERE id = ${userId}::uuid AND status = 'active' AND account_type = 'explorer'`);
    return rows.length > 0;
  }

  /** Q-35 (decided): the explorer follows the club, or has booked or queued for one of its sessions. */
  private async hasTie(clubId: string, userId: string): Promise<boolean> {
    const { rows } = await this.db.execute(sql`
      SELECT 1 WHERE EXISTS (SELECT 1 FROM club_follows f WHERE f.club_id = ${clubId}::uuid AND f.user_id = ${userId}::uuid)
        OR EXISTS (SELECT 1 FROM bookings b JOIN activity_sessions s ON s.id = b.session_id JOIN activities a ON a.id = s.activity_id
                   WHERE a.club_id = ${clubId}::uuid AND b.explorer_id = ${userId}::uuid)
        OR EXISTS (SELECT 1 FROM waitlist_entries w JOIN activity_sessions s ON s.id = w.session_id JOIN activities a ON a.id = s.activity_id
                   WHERE a.club_id = ${clubId}::uuid AND w.user_id = ${userId}::uuid)`);
    return rows.length > 0;
  }

  private async findByClientId(senderUserId: string, clientMessageId: string): Promise<MessageRow | null> {
    const { rows } = await this.db.execute<Record<string, unknown>>(sql`
      SELECT ${messageColumns('m', '')} FROM messages m WHERE m.sender_user_id = ${senderUserId}::uuid AND m.client_message_id = ${clientMessageId}`);
    return (rows[0] as unknown as MessageRow | undefined) ?? null;
  }

  private replayOf(row: MessageRow, access: Access, request: SendMessageRequest): MessageView {
    const sameSide = access.side.kind === 'club' ? row.sender_club_id === access.side.clubId : row.sender_club_id === null;
    if (row.conversation_id !== access.conversationId || row.body !== request.body || !sameSide) {
      throw ProblemException.businessRule(
        'CLIENT_MESSAGE_ID_REUSED',
        'clientMessageId already used',
        'You already sent a different message with this clientMessageId; use a new one for each message.',
      );
    }
    return toMessage(row, access.side);
  }

  /**
   * Q-36 (decided): one unread message notification per conversation and recipient. Until they read
   * it (or the conversation), further messages raise the unread count but no new notification or push.
   */
  private noUnreadMessageNotification(recipient: SQL, conversationId: SQL): SQL {
    return sql`NOT EXISTS (SELECT 1 FROM notifications n WHERE n.recipient_user_id = ${recipient} AND n.type = 'message.received'
      AND n.read_at IS NULL AND n.data->>'conversationId' = ${conversationId}::text)`;
  }

  /**
   * `message.received` for the other side (BR-NTF-2), unless it muted the conversation (BR-MSG-7).
   * The text names the sender only, never the message body: people type phone numbers (BR-NTF-5).
   */
  private async notifyMessage(tx: Transaction, row: MessageRow, access: Access, sender: Principal): Promise<void> {
    let title = sender.displayName;
    if (access.side.kind === 'club') {
      const { rows } = await tx.execute<{ name: string }>(sql`SELECT name FROM clubs WHERE id = ${access.side.clubId}::uuid`);
      title = rows[0]?.name ?? title;
    }
    const conversation = sql`${row.conversation_id}::uuid`;
    const data = (asClub: SQL) => sql`jsonb_build_object('conversationId', ${row.conversation_id}::text, 'messageId', ${row.id}::text) || ${asClub}`;
    await this.notifications.toEach(
      tx,
      sql`SELECT p.user_id, ${data(sql`'{}'::jsonb`)}
          FROM conversation_participants p
          WHERE p.conversation_id = ${conversation} AND p.id <> ${access.meId}::uuid AND p.user_id IS NOT NULL AND NOT p.muted
            AND ${this.noUnreadMessageNotification(sql`p.user_id`, conversation)}
          UNION ALL
          SELECT cs.user_id, ${data(sql`jsonb_build_object('asClubId', p.club_id::text)`)}
          FROM conversation_participants p
          JOIN club_staff cs ON cs.club_id = p.club_id AND (cs.role = 'owner' OR 'messaging'::club_permission = ANY(cs.permissions))
          WHERE p.conversation_id = ${conversation} AND p.id <> ${access.meId}::uuid AND p.club_id IS NOT NULL AND NOT p.muted
            AND ${this.noUnreadMessageNotification(sql`cs.user_id`, conversation)}`,
      { type: 'message.received', title, body: 'Sent you a message' },
      sender.id,
    );
  }

  private async readState(access: Access): Promise<ReadState> {
    const { rows } = await this.db.execute<{ last_read_message_id: string | null; read_ms: number | null; unread: number }>(sql`
      SELECT me.last_read_message_id, ${ms('me.last_read_at')} AS read_ms, ${unreadOf('me')} AS unread
      FROM conversation_participants me WHERE me.id = ${access.meId}::uuid`);
    const row = rows[0]!;
    return { conversationId: access.conversationId, lastReadMessageId: row.last_read_message_id, readAt: iso(row.read_ms), unreadCount: row.unread };
  }

  private roomOf(side: Side): string {
    return side.kind === 'user' ? userRoom(side.userId) : inboxRoom(side.clubId);
  }

  // --------------------------------------------------------------- delivery

  /**
   * After commit: `message.created`, then `conversation.updated` and `unread.counts`, to every
   * participant. Between two people the block check runs again here, so a block written after the
   * send commits still stops delivery (WEBSOCKET_EVENTS.md).
   */
  private async deliver(conversationId: string, rows: MessageRow[]): Promise<void> {
    const { rows: parts } = await this.db.execute<{ user_id: string | null; club_id: string | null; muted: boolean; unread: number; kind: string }>(sql`
      SELECT p.user_id, p.club_id, p.muted, ${unreadOf('p')} AS unread, c.kind
      FROM conversation_participants p JOIN conversations c ON c.id = p.conversation_id WHERE p.conversation_id = ${conversationId}::uuid`);
    const people = parts.filter((p) => p.user_id).map((p) => p.user_id!);
    let blocked = false;
    if (parts[0]?.kind === 'user_user' && people.length === 2) {
      const { rows: found } = await this.db.execute(sql`
        SELECT 1 FROM user_blocks WHERE (blocker_id = ${people[0]}::uuid AND blocked_id = ${people[1]}::uuid)
                                     OR (blocker_id = ${people[1]}::uuid AND blocked_id = ${people[0]}::uuid)`);
      blocked = found.length > 0;
    }
    for (const part of parts) {
      const side: Side = part.user_id ? { kind: 'user', userId: part.user_id } : { kind: 'club', clubId: part.club_id! };
      const room = this.roomOf(side);
      const visible = rows.filter((row) => {
        const own = side.kind === 'user' ? row.sender_club_id === null && row.sender_user_id === side.userId : row.sender_club_id === side.clubId;
        return own || !blocked;
      });
      for (const row of visible) this.realtime.emit(room, 'message.created', { conversationId, message: toMessage(row, side) });
      this.realtime.emit(room, 'conversation.updated', {
        conversationId,
        asClubId: side.kind === 'club' ? side.clubId : null,
        muted: part.muted,
        unreadCount: part.unread,
      });
      if (side.kind === 'user') await this.realtime.pushUserCounts(side.userId);
      else await this.realtime.pushClubCounts(side.clubId);
    }
  }

  /** `conversation.read` to the other side (read indicators), and fresh counts to the reader's side. */
  private async announceRead(access: Access, lastReadMessageId: string, readAt: string): Promise<void> {
    const { rows: parts } = await this.db.execute<{ id: string; user_id: string | null; club_id: string | null }>(sql`
      SELECT id, user_id, club_id FROM conversation_participants WHERE conversation_id = ${access.conversationId}::uuid`);
    const other = parts.find((p) => p.id !== access.meId);
    const reader = access.side.kind === 'user' ? { userId: access.side.userId } : { clubId: access.side.clubId };
    const blocked =
      access.kind === 'user_user' && access.side.kind === 'user' && other?.user_id
        ? (await this.db.execute(sql`SELECT 1 WHERE NOT (${visiblePerson(sql`${other.user_id}::uuid`, access.side.userId)})`)).rows.length > 0
        : false;
    if (other && !blocked) {
      const room = other.user_id ? userRoom(other.user_id) : inboxRoom(other.club_id!);
      this.realtime.emit(room, 'conversation.read', { conversationId: access.conversationId, reader, lastReadMessageId, readAt });
    }
    const state = await this.readState(access);
    const { rows } = await this.db.execute<{ muted: boolean }>(sql`SELECT muted FROM conversation_participants WHERE id = ${access.meId}::uuid`);
    this.realtime.emit(this.roomOf(access.side), 'conversation.updated', {
      conversationId: access.conversationId,
      asClubId: access.side.kind === 'club' ? access.side.clubId : null,
      muted: rows[0]?.muted ?? false,
      unreadCount: state.unreadCount,
    });
    if (access.side.kind === 'user') await this.realtime.pushUserCounts(access.side.userId);
    else await this.realtime.pushClubCounts(access.side.clubId);
  }

  private logDeliveryError(error: unknown): void {
    this.logger.warn({ msg: 'realtime delivery failed; clients catch up through REST', error: error instanceof Error ? error.message : String(error) });
  }
}

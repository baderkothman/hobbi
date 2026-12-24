import { Inject, Injectable, Logger } from '@nestjs/common';
import { SessionService } from '@nestjs/authentication';
import { ServerEvents, type ServerEnvelope, type ServerEventData, type ServerEventName, type SessionRevokedReason } from '@hobbi/validation';
import { and, eq, gt, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Namespace } from 'socket.io';
import { DRIZZLE, type Database } from '../../database/database.module.js';
import { authRefreshTokenFamilies, users } from '../../database/schema/index.js';
import { inboxCounts } from '../messaging/unread.js';

export const userRoom = (userId: string) => `user:${userId}`;
export const inboxRoom = (clubId: string) => `club:${clubId}:inbox`;
const INBOX_ROOM = /^club:([0-9a-f-]{36}):inbox$/;

/** What the handshake binds to a socket. `sessionKey` is `w_<stored session id>` or `n_<native handle>`. */
export interface RealtimeSocketData {
  userId: string;
  sessionKey: string;
}

/**
 * Server → client delivery (WEBSOCKET_EVENTS.md). Services call it **after** their transaction
 * commits, so a rolled-back write never produces an event. Every `data` is validated against its
 * Zod schema first; a payload that fails is a bug, logged and not sent. Delivery is at most once:
 * clients catch up through REST after a reconnect.
 *
 * Works through room operations only (`to`, `in().fetchSockets()`), so a Socket.IO adapter for
 * several instances can be added later without changing callers (D-008).
 */
@Injectable()
export class RealtimeService {
  private readonly logger = new Logger(RealtimeService.name);
  private ns: Namespace | null = null;

  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly sessions: SessionService,
  ) {}

  /** Called by the gateway once the namespace exists. Before that (the OpenAPI export, unit tests) emits are no-ops. */
  attach(ns: Namespace): void {
    this.ns = ns;
  }

  envelope<E extends ServerEventName>(type: E, data: ServerEventData<E>): ServerEnvelope<E> | null {
    const parsed = ServerEvents[type].safeParse(data);
    if (!parsed.success) {
      this.logger.error({ msg: 'realtime payload failed its schema; not sent', event: type, issues: parsed.error.issues.length });
      return null;
    }
    return { type, occurredAt: new Date().toISOString(), data: parsed.data as ServerEventData<E> };
  }

  emit<E extends ServerEventName>(rooms: string | readonly string[], type: E, data: ServerEventData<E>): void {
    if (!this.ns) return;
    const list = typeof rooms === 'string' ? [rooms] : [...new Set(rooms)];
    if (list.length === 0) return;
    const envelope = this.envelope(type, data);
    if (envelope) this.ns.to(list).emit(type, envelope);
  }

  // ------------------------------------------------------------ unread counts

  /** `unread.counts` for a person's own inbox and notifications. */
  async pushUserCounts(userId: string): Promise<void> {
    if (!this.ns) return;
    try {
      // Nobody connected, nothing to count: large fan-outs (campaigns) skip almost everyone.
      if ((await this.ns.in(userRoom(userId)).fetchSockets()).length === 0) return;
      const [inbox, notifications] = await Promise.all([inboxCounts(this.db, { userId }), this.unreadNotifications(userId)]);
      this.emit(userRoom(userId), 'unread.counts', { notifications, conversations: inbox.conversations });
    } catch (error) {
      this.logger.warn({ msg: 'unread counts not sent', error: error instanceof Error ? error.message : String(error) });
    }
  }

  /** `unread.counts` scoped to one club inbox, for the staff in its room. */
  async pushClubCounts(clubId: string): Promise<void> {
    if (!this.ns) return;
    try {
      if ((await this.ns.in(inboxRoom(clubId)).fetchSockets()).length === 0) return;
      const inbox = await inboxCounts(this.db, { clubId });
      this.emit(inboxRoom(clubId), 'unread.counts', { clubId, conversations: inbox.conversations });
    } catch (error) {
      this.logger.warn({ msg: 'club unread counts not sent', error: error instanceof Error ? error.message : String(error) });
    }
  }

  async unreadNotifications(userId: string): Promise<number> {
    const { rows } = await this.db.execute<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM notifications WHERE recipient_user_id = ${userId}::uuid AND read_at IS NULL`,
    );
    return rows[0]?.n ?? 0;
  }

  // --------------------------------------------------------------- club rooms

  /** Clubs whose inbox the user may read: the owner, and managers holding `messaging` (BR-MSG-2). */
  async inboxClubs(userId: string): Promise<string[]> {
    const { rows } = await this.db.execute<{ club_id: string }>(sql`
      SELECT cs.club_id FROM club_staff cs JOIN clubs c ON c.id = cs.club_id AND c.deleted_at IS NULL
      WHERE cs.user_id = ${userId}::uuid AND (cs.role = 'owner' OR 'messaging'::club_permission = ANY(cs.permissions))`);
    return rows.map((r) => r.club_id);
  }

  /**
   * Recomputes the user's club inbox rooms on every socket (BR-CLB-4). Called after a manager is
   * removed, leaves, gains or loses `messaging`, or joins a club. Leaving takes effect at once.
   */
  async syncClubRooms(userId: string): Promise<void> {
    try {
      await this.syncClubRoomsOrThrow(userId);
    } catch (error) {
      // Called after the change committed: the HTTP answer must not turn into a 500 for it.
      this.logger.error({ msg: 'club rooms not synced', userId }, error instanceof Error ? error.stack : String(error));
    }
  }

  private async syncClubRoomsOrThrow(userId: string): Promise<void> {
    if (!this.ns) return;
    const sockets = await this.ns.in(userRoom(userId)).fetchSockets();
    if (sockets.length === 0) return;
    const allowed = new Set((await this.inboxClubs(userId)).map(inboxRoom));
    for (const socket of sockets) {
      for (const room of socket.rooms) {
        if (INBOX_ROOM.test(room) && !allowed.has(room)) socket.leave(room);
      }
      const missing = [...allowed].filter((room) => !socket.rooms.has(room));
      if (missing.length) socket.join(missing);
    }
  }

  // --------------------------------------------------------------- revocation

  /**
   * Re-checks every socket of the user against the live sessions and the account status, and
   * disconnects those that no longer hold one, after `session.revoked`. Called after logout,
   * session revocation, a password change or reset, a deletion request and a suspension; each
   * caller says why. Only the sockets whose own sign-in ended are dropped.
   */
  async revalidateUser(userId: string, reason: SessionRevokedReason): Promise<number> {
    try {
      return await this.revalidateUserOrThrow(userId, reason);
    } catch (error) {
      // Called after the sign-in ended: the HTTP answer must not turn into a 500 for it.
      this.logger.error({ msg: 'sockets not revalidated', userId, reason }, error instanceof Error ? error.stack : String(error));
      return 0;
    }
  }

  private async revalidateUserOrThrow(userId: string, reason: SessionRevokedReason): Promise<number> {
    if (!this.ns) return 0;
    const sockets = await this.ns.in(userRoom(userId)).fetchSockets();
    if (sockets.length === 0) return 0;
    const [account] = await this.db.select({ status: users.status }).from(users).where(eq(users.id, userId)).limit(1);
    const live = new Set<string>();
    if (account?.status === 'active') {
      for (const session of await this.sessions.list(userId)) live.add(`w_${session.id}`);
      const families = await this.db
        .select({ handle: authRefreshTokenFamilies.sessionHandle })
        .from(authRefreshTokenFamilies)
        .where(
          and(
            eq(authRefreshTokenFamilies.userId, userId),
            isNull(authRefreshTokenFamilies.revokedAt),
            isNotNull(authRefreshTokenFamilies.sessionHandle),
            gt(authRefreshTokenFamilies.familyExpiresAt, sql`now()`),
          ),
        );
      for (const family of families) live.add(`n_${family.handle}`);
    }
    let dropped = 0;
    for (const socket of sockets) {
      const data = socket.data as Partial<RealtimeSocketData>;
      if (data.sessionKey && live.has(data.sessionKey)) continue;
      const envelope = this.envelope('session.revoked', { reason });
      if (envelope) socket.emit('session.revoked', envelope);
      socket.disconnect();
      dropped++;
    }
    return dropped;
  }

  /** Every socket of the user, whatever their sessions (suspension, M13). */
  async disconnectUser(userId: string, reason: SessionRevokedReason): Promise<void> {
    if (!this.ns) return;
    const envelope = this.envelope('session.revoked', { reason });
    if (envelope) this.ns.to(userRoom(userId)).emit('session.revoked', envelope);
    this.ns.in(userRoom(userId)).disconnectSockets();
  }
}

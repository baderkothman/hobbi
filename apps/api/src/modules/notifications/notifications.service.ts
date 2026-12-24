import { Inject, Injectable } from '@nestjs/common';
import { Outbox } from '@nestjs/outbox';
import { and, desc, eq, isNull, sql, type SQL } from 'drizzle-orm';
import type { ClubPermission, NotificationPage, NotificationsQuery, NotificationView } from '@hobbi/validation';
import { ProblemException } from '../../common/http/problem.exception.js';
import { Cursors } from '../../common/pagination/cursor.js';
import { DRIZZLE, type Database, type Transaction } from '../../database/database.module.js';
import { notifications } from '../../database/schema/index.js';
import type { Principal } from '../auth/principal.js';
import { RealtimeService } from '../realtime/realtime.service.js';

export type NotificationType = (typeof notifications.$inferSelect)['type'];

/** What a producer says. `data` holds entity ids only; text is short and never contact details (BR-NTF-5). */
export interface NotificationContent {
  type: NotificationType;
  title: string;
  body: string;
  data: Record<string, string>;
}

export const PUSH_TOPIC = 'push.deliver';
/** Notification ids per outbox message: fan-outs (announcements to big sessions) are split. */
const PUSH_CHUNK = 500;
const TITLE_MAX = 80;
const BODY_MAX = 500;

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/**
 * Notifications (BR-NTF-1..5). Producers call the `to*` methods inside the transaction of the
 * business change, so a rolled-back change leaves no notification and no push. Recipients are
 * chosen with one `INSERT … SELECT`; the actor is always left out. Push delivery is queued in
 * the same transaction as outbox messages carrying notification ids only.
 */
@Injectable()
export class NotificationsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly outbox: Outbox,
    private readonly cursors: Cursors,
    private readonly realtime: RealtimeService,
  ) {}

  // ------------------------------------------------------------ producers

  /** Specific users (an explorer, the person offered a seat, a club owner). */
  toUsers(tx: Transaction, userIds: readonly string[], content: NotificationContent, actorUserId: string | null): Promise<number> {
    const ids = [...new Set(userIds)];
    if (ids.length === 0) return Promise.resolve(0);
    return this.insert(tx, sql`SELECT u FROM unnest(${`{${ids.join(',')}}`}::uuid[]) AS u`, content, actorUserId);
  }

  /** The club's owner and the managers holding `permission`. */
  toClubStaff(tx: Transaction, clubId: string, permission: ClubPermission, content: NotificationContent, actorUserId: string | null): Promise<number> {
    return this.insert(
      tx,
      sql`SELECT cs.user_id FROM club_staff cs
          WHERE cs.club_id = ${clubId}::uuid AND (cs.role = 'owner' OR ${permission}::club_permission = ANY(cs.permissions))`,
      content,
      actorUserId,
    );
  }

  /** The club's owner only (verification, account-level club matters). */
  toClubOwner(tx: Transaction, clubId: string, content: NotificationContent, actorUserId: string | null): Promise<number> {
    return this.insert(tx, sql`SELECT cs.user_id FROM club_staff cs WHERE cs.club_id = ${clubId}::uuid AND cs.role = 'owner'`, content, actorUserId);
  }

  /** Explorers holding a booking of the session in one of `statuses`. */
  toSessionBookers(
    tx: Transaction,
    sessionId: string,
    statuses: readonly ('pending' | 'approved')[],
    content: NotificationContent,
    actorUserId: string | null,
  ): Promise<number> {
    const list = sql.join(statuses.map((s) => sql`${s}::booking_status`), sql`, `);
    return this.insert(
      tx,
      sql`SELECT DISTINCT b.explorer_id FROM bookings b WHERE b.session_id = ${sessionId}::uuid AND b.status IN (${list})`,
      content,
      actorUserId,
    );
  }

  /**
   * Recipients that each get their own `data`: `rows` selects `(recipient uuid, data jsonb)`, with
   * entity ids only (a broadcast copy lands in each recipient's own conversation).
   */
  toEach(tx: Transaction, rows: SQL, content: Omit<NotificationContent, 'data'>, actorUserId: string | null): Promise<number> {
    return this.insertRows(tx, rows, content, actorUserId);
  }

  private insert(tx: Transaction, recipients: SQL, content: NotificationContent, actorUserId: string | null): Promise<number> {
    return this.insertRows(tx, sql`SELECT s.recipient, ${JSON.stringify(content.data)}::jsonb FROM (${recipients}) AS s(recipient)`, content, actorUserId);
  }

  private async insertRows(tx: Transaction, rowsSql: SQL, content: Omit<NotificationContent, 'data'>, actorUserId: string | null): Promise<number> {
    const { rows } = await tx.execute<{ id: string }>(sql`
      INSERT INTO notifications (recipient_user_id, type, title, body, data)
      SELECT r.recipient, ${content.type}::notification_type, ${clip(content.title, TITLE_MAX)}, ${clip(content.body, BODY_MAX)}, r.data
      FROM (${rowsSql}) AS r(recipient, data)
      WHERE r.recipient IS NOT NULL ${actorUserId ? sql`AND r.recipient <> ${actorUserId}::uuid` : sql``}
      RETURNING id`);
    const ids = rows.map((r) => r.id);
    for (let i = 0; i < ids.length; i += PUSH_CHUNK) {
      // Unkeyed: push needs no ordering, and a key would take an advisory lock held to commit.
      await this.outbox.add(tx, { topic: PUSH_TOPIC, payload: { notificationIds: ids.slice(i, i + PUSH_CHUNK) }, key: null });
    }
    return ids.length;
  }

  // -------------------------------------------------------------- readers

  /** The caller's notifications, newest first, with the unread count. */
  async list(user: Principal, query: NotificationsQuery): Promise<NotificationPage> {
    const scope = { user: user.id, unread: query.unread ?? null };
    const conditions: SQL[] = [eq(notifications.recipientUserId, user.id)];
    if (query.unread) conditions.push(isNull(notifications.readAt));
    if (query.cursor) {
      const after = this.cursors.decode<{ at: string; id: string }>(query.cursor, scope);
      conditions.push(sql`(${notifications.createdAt}, ${notifications.id}) < (${after.at}::timestamptz, ${after.id}::uuid)`);
    }
    const [rows, [count]] = await Promise.all([
      this.db
        .select({ row: notifications, at: sql<string>`${notifications.createdAt}::text` })
        .from(notifications)
        .where(and(...conditions))
        .orderBy(desc(notifications.createdAt), desc(notifications.id))
        .limit(query.limit + 1),
      this.db
        .select({ n: sql<number>`count(*)::int` })
        .from(notifications)
        .where(and(eq(notifications.recipientUserId, user.id), isNull(notifications.readAt))),
    ]);
    const hasMore = rows.length > query.limit;
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      data: page.map((r) => toView(r.row)),
      page: { hasMore, nextCursor: hasMore && last ? this.cursors.encode({ at: last.at, id: last.row.id }, scope) : null },
      unreadCount: count?.n ?? 0,
    };
  }

  /** Idempotent: marking a read notification again keeps its first read time. */
  async markRead(user: Principal, notificationId: string): Promise<NotificationView> {
    const [row] = await this.db
      .update(notifications)
      .set({ readAt: sql`coalesce(${notifications.readAt}, now())` })
      .where(and(eq(notifications.id, notificationId), eq(notifications.recipientUserId, user.id)))
      .returning();
    if (!row) throw ProblemException.notFound('No such notification.');
    void this.realtime.pushUserCounts(user.id);
    return toView(row);
  }

  async markAllRead(user: Principal): Promise<{ markedRead: number; unreadCount: number }> {
    const rows = await this.db
      .update(notifications)
      .set({ readAt: sql`now()` })
      .where(and(eq(notifications.recipientUserId, user.id), isNull(notifications.readAt)))
      .returning({ id: notifications.id });
    void this.realtime.pushUserCounts(user.id);
    return { markedRead: rows.length, unreadCount: 0 };
  }

  async remove(user: Principal, notificationId: string): Promise<void> {
    const rows = await this.db
      .delete(notifications)
      .where(and(eq(notifications.id, notificationId), eq(notifications.recipientUserId, user.id)))
      .returning({ id: notifications.id });
    if (!rows.length) throw ProblemException.notFound('No such notification.');
    void this.realtime.pushUserCounts(user.id);
  }
}

export function toView(row: typeof notifications.$inferSelect): NotificationView {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    data: row.data,
    readAt: row.readAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

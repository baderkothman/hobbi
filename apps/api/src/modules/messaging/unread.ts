import { sql, type SQL } from 'drizzle-orm';
import type { DbExecutor } from '../../database/database.module.js';

/**
 * Messages after a participant's read position (BR-MSG-5), written by the other side. The position
 * is a message, compared by `(created_at, id)`; `last_read_at` only records when it was set. `p`
 * is the `conversation_participants` alias in the surrounding query.
 */
export function unreadOf(p: string): SQL {
  const alias = sql.raw(p);
  return sql`(SELECT count(*)::int FROM messages m
    WHERE m.conversation_id = ${alias}.conversation_id
      AND (${alias}.last_read_message_id IS NULL
        OR (m.created_at, m.id) > (SELECT r.created_at, r.id FROM messages r WHERE r.id = ${alias}.last_read_message_id))
      AND CASE WHEN ${alias}.user_id IS NOT NULL THEN m.sender_user_id IS DISTINCT FROM ${alias}.user_id
               ELSE m.sender_club_id IS DISTINCT FROM ${alias}.club_id END)`;
}

export interface InboxCounts {
  conversations: number;
  messages: number;
}

/** Unread totals of a person's own inbox or of a club inbox. */
export async function inboxCounts(db: DbExecutor, side: { userId: string } | { clubId: string }): Promise<InboxCounts> {
  const where = 'userId' in side ? sql`p.user_id = ${side.userId}::uuid` : sql`p.club_id = ${side.clubId}::uuid`;
  const { rows } = await db.execute<{ conversations: number; messages: number }>(sql`
    SELECT count(*) FILTER (WHERE x.unread > 0)::int AS conversations, coalesce(sum(x.unread), 0)::int AS messages
    FROM (SELECT ${unreadOf('p')} AS unread FROM conversation_participants p WHERE ${where}) x`);
  return rows[0] ?? { conversations: 0, messages: 0 };
}

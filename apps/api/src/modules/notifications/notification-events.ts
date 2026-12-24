import { Inject, Injectable } from '@nestjs/common';
import { OnOutboxMessage } from '@nestjs/outbox';
import { sql } from 'drizzle-orm';
import { DRIZZLE, type Database } from '../../database/database.module.js';
import { notifications } from '../../database/schema/index.js';
import { RealtimeService, userRoom } from '../realtime/realtime.service.js';
import { PUSH_TOPIC, toView } from './notifications.service.js';

/**
 * `notification.created` and `unread.counts` over Socket.IO (WEBSOCKET_EVENTS.md). A second
 * consumer of the push messages every producer already queues in its transaction, so events go out
 * only after commit, for every producer, with no change to them. Its own inbox identity keeps it
 * independent of push retries. The same staleness rules as push apply: a notification read,
 * dismissed, or reminding of a session cancelled meanwhile is not sent.
 */
@Injectable()
export class NotificationEvents {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly realtime: RealtimeService,
  ) {}

  @OnOutboxMessage(PUSH_TOPIC, { consumer: 'realtime-notifications' })
  async deliver(payload: { notificationIds?: unknown }): Promise<void> {
    const ids = Array.isArray(payload?.notificationIds) ? payload.notificationIds.filter((id): id is string => typeof id === 'string') : [];
    if (ids.length === 0) return;
    const rows = await this.db
      .select()
      .from(notifications)
      .where(
        sql`${notifications.id} IN (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)})
          AND ${notifications.readAt} IS NULL
          AND EXISTS (SELECT 1 FROM users u WHERE u.id = ${notifications.recipientUserId} AND u.status = 'active')
          AND NOT (${notifications.type} = 'activity.reminder' AND NOT EXISTS (
            SELECT 1 FROM activity_sessions s WHERE s.id = (${notifications.data}->>'sessionId')::uuid AND s.status = 'scheduled' AND s.starts_at > now()))`,
      )
      .orderBy(notifications.createdAt, notifications.id);
    for (const row of rows) this.realtime.emit(userRoom(row.recipientUserId), 'notification.created', { notification: toView(row) });
    for (const recipient of new Set(rows.map((r) => r.recipientUserId))) await this.realtime.pushUserCounts(recipient);
  }
}

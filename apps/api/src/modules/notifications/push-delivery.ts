import { Inject, Injectable, Logger } from '@nestjs/common';
import { OnOutboxMessage, type OutboxHandlerContext } from '@nestjs/outbox';
import { inArray, sql } from 'drizzle-orm';
import { DRIZZLE, type Database } from '../../database/database.module.js';
import { notifications, pushDevices } from '../../database/schema/index.js';
import { PUSH_TOPIC } from './notifications.service.js';
import { batchesByNotification } from './push-batches.js';
import { type PushMessage, PushTransportHolder } from './push-transport.js';

/** Devices pushed per recipient (the most recently registered): keeps a notification within one Expo request. */
export const MAX_DEVICES_PER_USER = 10;

interface Row extends Record<string, unknown> {
  notification_id: string;
  type: string;
  title: string;
  body: string;
  data: Record<string, string>;
  device_id: string;
  token: string;
}

/**
 * Sends the push for queued notifications (BR-NTF-1, BR-NTF-4). The outbox message carries only
 * notification ids; everything else is read now, so:
 * - a deleted, suspended or anonymized recipient, a dismissed or already read notification, and a
 *   reminder for a session that was cancelled meanwhile are skipped;
 * - dead letters never hold personal data.
 *
 * **Each Expo request is its own unit.** Requests are cut at notification boundaries (a recipient's
 * devices are never split), and once Expo accepts one, its notifications get `pushed_at`. A retry
 * after a 429 or 5xx on a later request sends only what was not accepted yet. The one remaining
 * duplicate is a crash between Expo's acceptance and the `pushed_at` write: accepted, as a lost
 * push is worse than a rare repeat.
 */
@Injectable()
export class PushDelivery {
  private readonly logger = new Logger(PushDelivery.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly push: PushTransportHolder,
  ) {}

  @OnOutboxMessage(PUSH_TOPIC, { consumer: 'expo-push' })
  async deliver(payload: { notificationIds?: unknown }, context: OutboxHandlerContext): Promise<void> {
    const ids = Array.isArray(payload?.notificationIds) ? payload.notificationIds.filter((id): id is string => typeof id === 'string') : [];
    if (ids.length === 0) return;
    const { rows } = await this.db.execute<Row>(sql`
      SELECT n.id AS notification_id, n.type, n.title, n.body, n.data, d.id AS device_id, d.expo_push_token AS token
      FROM notifications n
      JOIN users u ON u.id = n.recipient_user_id AND u.status IN ('active', 'pending_deletion')
      JOIN (
        SELECT pd.*, row_number() OVER (PARTITION BY pd.user_id ORDER BY pd.updated_at DESC, pd.id) AS rank
        FROM push_devices pd WHERE pd.disabled_at IS NULL
      ) d ON d.user_id = n.recipient_user_id AND d.rank <= ${MAX_DEVICES_PER_USER}
      WHERE n.id IN (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)})
        AND n.read_at IS NULL AND n.pushed_at IS NULL
        AND NOT (n.type = 'activity.reminder' AND NOT EXISTS (
          SELECT 1 FROM activity_sessions s WHERE s.id = (n.data->>'sessionId')::uuid AND s.status = 'scheduled' AND s.starts_at > now()))
      ORDER BY n.id, d.id`);
    if (rows.length === 0) return;

    for (const batch of batchesByNotification(rows)) {
      const messages: PushMessage[] = batch.map((r) => ({
        to: r.token,
        title: r.title,
        body: r.body,
        data: { ...r.data, type: r.type, notificationId: r.notification_id },
        sound: 'default',
        priority: r.type === 'waitlist.offered' || r.type === 'session.cancelled' ? 'high' : 'default',
      }));
      const tickets = await this.push.transport.send(messages, context.signal);
      const gone = new Set<string>();
      tickets.forEach((ticket, index) => {
        if (ticket.status === 'error' && ticket.details?.error === 'DeviceNotRegistered') gone.add(batch[index]!.device_id);
      });
      await this.db
        .update(notifications)
        .set({ pushedAt: sql`now()` })
        .where(inArray(notifications.id, [...new Set(batch.map((r) => r.notification_id))]));
      if (gone.size) {
        await this.db.update(pushDevices).set({ disabledAt: sql`now()`, updatedAt: sql`now()` }).where(inArray(pushDevices.id, [...gone]));
        this.logger.log({ msg: 'push devices disabled (DeviceNotRegistered)', devices: gone.size });
      }
    }
  }
}

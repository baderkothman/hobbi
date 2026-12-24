import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { PostgresOutboxStore } from '@nestjs/outbox/postgres';
import { Cron } from '@nestjs/schedule';
import { and, eq, lt, sql } from 'drizzle-orm';
import type { AnnouncementView, PushDeviceView, RegisterPushDeviceRequest } from '@hobbi/validation';
import { ProblemException } from '../../common/http/problem.exception.js';
import { DRIZZLE, type Database } from '../../database/database.module.js';
import { activities, activitySessions, notificationKeys, pushDevices, sessionAnnouncements } from '../../database/schema/index.js';
import type { Principal } from '../auth/principal.js';
import { ClubAccess } from '../clubs/club-access.service.js';
import { NotificationsService } from './notifications.service.js';

const HOUR = 3_600_000;
/** BR-ATT-2's window, reused: announcements up to 7 days after the session ends. */
const ANNOUNCE_AFTER_END = 7 * 24 * HOUR;

/** Push device registration (Q-11): one row per Expo token, moved to whoever registers it last. */
@Injectable()
export class PushDevicesService {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async register(user: Principal, input: RegisterPushDeviceRequest): Promise<PushDeviceView> {
    const [row] = await this.db
      .insert(pushDevices)
      .values({ userId: user.id, expoPushToken: input.expoPushToken, platform: input.platform })
      .onConflictDoUpdate({
        target: pushDevices.expoPushToken,
        set: { userId: user.id, platform: input.platform, disabledAt: null, updatedAt: sql`now()` },
      })
      .returning();
    return toDeviceView(row!);
  }

  async unregister(user: Principal, deviceId: string): Promise<void> {
    const rows = await this.db
      .delete(pushDevices)
      .where(and(eq(pushDevices.id, deviceId), eq(pushDevices.userId, user.id)))
      .returning({ id: pushDevices.id });
    if (!rows.length) throw ProblemException.notFound('No such device.');
  }
}

const toDeviceView = (row: typeof pushDevices.$inferSelect): PushDeviceView => ({
  id: row.id,
  platform: row.platform,
  enabled: row.disabledAt === null,
  createdAt: row.createdAt.toISOString(),
});

/** Session announcements (BR-ATT-3): notification-only messages to approved participants. */
@Injectable()
export class AnnouncementsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly clubAccess: ClubAccess,
    private readonly notifications: NotificationsService,
  ) {}

  async send(user: Principal, sessionId: string, message: string): Promise<AnnouncementView> {
    const [session] = await this.db
      .select({ clubId: activities.clubId, title: activities.title, activityId: activities.id, status: activitySessions.status, endsAt: activitySessions.endsAt })
      .from(activitySessions)
      .innerJoin(activities, eq(activities.id, activitySessions.activityId))
      .where(eq(activitySessions.id, sessionId));
    if (!session) throw ProblemException.notFound('No such session.');
    await this.clubAccess.require(user, session.clubId, 'bookings.manage');
    if (session.status === 'cancelled' || session.endsAt.getTime() + ANNOUNCE_AFTER_END < Date.now()) {
      throw ProblemException.conflict('SESSION_INVALID_STATE', 'Session closed', 'Announcements go to sessions that are not cancelled, until 7 days after they end.');
    }
    const row = await this.db.transaction(async (tx) => {
      const [created] = await tx
        .insert(sessionAnnouncements)
        .values({ sessionId, authorUserId: user.id, message, recipientCount: 0 })
        .returning();
      const count = await this.notifications.toSessionBookers(
        tx,
        sessionId,
        ['approved'],
        {
          type: 'announcement',
          title: session.title,
          body: message,
          data: { announcementId: created!.id, sessionId, activityId: session.activityId, clubId: session.clubId },
        },
        user.id,
      );
      const [updated] = await tx
        .update(sessionAnnouncements)
        .set({ recipientCount: count })
        .where(eq(sessionAnnouncements.id, created!.id))
        .returning();
      return updated!;
    });
    return { id: row.id, sessionId, message: row.message, recipientCount: row.recipientCount, createdAt: row.createdAt.toISOString() };
  }
}

interface DueReminder extends Record<string, unknown> {
  booking_id: string;
  explorer_id: string;
  session_id: string;
  activity_id: string;
  club_id: string;
  title: string;
}

const REMINDERS = [
  { kind: '24h', lead: 24 * HOUR, until: 2 * HOUR, text: 'starts within 24 hours' },
  { kind: '2h', lead: 2 * HOUR, until: 0, text: 'starts within 2 hours' },
] as const;
const REMINDER_BATCH = 500;
const INBOX_RETENTION_MS = 7 * 24 * HOUR;

/**
 * Activity reminders (BR-NTF-3, Q-11): 24 hours and 2 hours before the start, for approved bookings
 * of scheduled sessions. Each is sent once per booking and start time: its key
 * (`reminder:<kind>:<bookingId>:<start>`, so a moved session is reminded of again) is
 * inserted with ON CONFLICT DO NOTHING in the same transaction as the notification, so
 * concurrent sweeps cannot both send it. A reminder whose moment passed before the booking was
 * approved is skipped (the approval itself was the news); the 24-hour one is not sent inside the
 * 2-hour window.
 */
@Injectable()
export class RemindersSweeper {
  private readonly logger = new Logger(RemindersSweeper.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly notifications: NotificationsService,
    @Optional() @Inject(PostgresOutboxStore) private readonly outboxStore: PostgresOutboxStore | null,
  ) {}

  /**
   * Keeps two tables from growing forever: the outbox inbox (dedup records, needed only while a
   * message can still be redelivered: retries span under an hour) and reminder keys (needed only
   * until the session starts).
   */
  async housekeeping(): Promise<{ inbox: number; keys: number }> {
    const inbox = this.outboxStore ? await this.outboxStore.pruneInbox(Date.now() - INBOX_RETENTION_MS) : 0;
    const keys = await this.db.delete(notificationKeys).where(lt(notificationKeys.createdAt, sql`now() - interval '30 days'`)).returning({ key: notificationKeys.key });
    return { inbox, keys: keys.length };
  }

  @Cron('*/5 * * * *', { name: 'activity-reminders', waitForCompletion: true })
  async run(): Promise<number> {
    let sent = 0;
    try {
      for (const reminder of REMINDERS) {
        for (;;) {
          const batch = await this.db.transaction(async (tx) => {
            const { rows } = await tx.execute<DueReminder>(sql`
              WITH due AS (
                SELECT b.id AS booking_id, b.explorer_id, s.id AS session_id, a.id AS activity_id, a.club_id, a.title,
                       ${`reminder:${reminder.kind}:`} || b.id::text || ':' || floor(extract(epoch FROM s.starts_at))::bigint::text AS key
                FROM bookings b
                JOIN activity_sessions s ON s.id = b.session_id
                JOIN activities a ON a.id = s.activity_id
                WHERE b.status = 'approved' AND s.status = 'scheduled'
                  AND s.starts_at > now() + ${reminder.until} * interval '1 millisecond'
                  AND s.starts_at <= now() + ${reminder.lead} * interval '1 millisecond'
                  AND b.decided_at <= s.starts_at - ${reminder.lead} * interval '1 millisecond'
                  AND NOT EXISTS (SELECT 1 FROM notification_keys k WHERE k.key = ${`reminder:${reminder.kind}:`} || b.id::text || ':' || floor(extract(epoch FROM s.starts_at))::bigint::text)
                LIMIT ${REMINDER_BATCH}
              ), claimed AS (
                INSERT INTO notification_keys (key)
                SELECT key FROM due
                ON CONFLICT DO NOTHING
                RETURNING key
              )
              SELECT due.* FROM due JOIN claimed ON claimed.key = due.key`);
            for (const row of rows) {
              await this.notifications.toUsers(
                tx,
                [row.explorer_id],
                {
                  type: 'activity.reminder',
                  title: row.title,
                  body: `Your session ${reminder.text}.`,
                  data: { bookingId: row.booking_id, sessionId: row.session_id, activityId: row.activity_id, clubId: row.club_id },
                },
                null,
              );
            }
            return rows.length;
          });
          sent += batch;
          if (batch < REMINDER_BATCH) break;
        }
      }
      if (sent) this.logger.log({ msg: 'activity reminders', sent });
      await this.housekeeping();
    } catch (error) {
      this.logger.error({ msg: 'activity reminders failed' }, error instanceof Error ? error.stack : String(error));
    }
    return sent;
  }
}

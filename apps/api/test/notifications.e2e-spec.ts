import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { InMemoryMailTransport } from '@nestjs/mail';
import { OutboxRelay } from '@nestjs/outbox';
import {
  AnnouncementView,
  BookingView,
  MarkAllReadResult,
  NotificationPage,
  NotificationView,
  ProblemDetails,
  PushDeviceView,
  WaitlistEntryView,
} from '@hobbi/validation';
import type { Pool } from 'pg';
import request from 'supertest';
import { PG_POOL } from '../src/database/database.module.js';
import { MailTransportHolder } from '../src/infrastructure/mail/mail.module.js';
import { AccountsService } from '../src/modules/accounts/accounts.service.js';
import { RemindersSweeper } from '../src/modules/notifications/notifications-extras.service.js';
import { MemoryPushTransport, PushTransportHolder } from '../src/modules/notifications/push-transport.js';
import { type Account, type Auth, bookingFixtures, PASSWORD } from './support/booking-fixtures.js';
import { clearOutbox } from './support/test-database.js';
import { createTestApp } from './support/test-app.js';

const problem = (res: request.Response) => ProblemDetails.parse(res.body);
const token = () => `ExponentPushToken[${randomUUID().replace(/-/g, '').slice(0, 22)}]`;
const PHONE = '+36301234567';

describe('Notifications, push and reminders (M6)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<NestExpressApplication['getHttpServer']>;
  let pool: Pool;
  let mail: InMemoryMailTransport;
  let push: MemoryPushTransport;
  const fx = bookingFixtures(() => ({ http, pool, mail }));
  const { signUp, makeClub, makeSession, addManager, book } = fx;

  const list = async (auth: Auth, query: Record<string, string> = {}) =>
    NotificationPage.parse((await request(http).get('/v1/notifications').query(query).set(auth).expect(200)).body);
  const types = async (account: Account) => (await list(account.auth, { limit: '100' })).data.map((n) => n.type);
  const register = async (account: Account, expoPushToken = token()) => {
    PushDeviceView.parse((await request(http).post('/v1/push-devices').set(account.auth).send({ expoPushToken, platform: 'ios' }).expect(200)).body);
    return expoPushToken;
  };
  const relay = () => app.get(OutboxRelay).runOnce();
  const outboxCount = async () => (await pool.query<{ n: number }>('SELECT count(*)::int AS n FROM outbox.messages')).rows[0]!.n;
  const notificationCount = async () => (await pool.query<{ n: number }>('SELECT count(*)::int AS n FROM notifications')).rows[0]!.n;

  beforeAll(async () => {
    app = await createTestApp();
    http = app.getHttpServer();
    pool = app.get(PG_POOL);
    mail = app.get(MailTransportHolder).transport as InMemoryMailTransport;
    push = app.get(PushTransportHolder).transport as MemoryPushTransport;
    await pool.query('TRUNCATE users, clubs, notification_keys CASCADE');
    await clearOutbox(pool);
  });
  afterEach(async () => {
    expect(await fx.reconcile()).toEqual([]);
  });
  afterAll(async () => {
    await pool.query('TRUNCATE users, clubs, notification_keys CASCADE');
    await clearOutbox(pool);
    await app.close();
  });

  describe('booking notifications reach the other party, never the actor (BR-BKG-11, BR-NTF-5)', () => {
    it('requests go to staff with bookings.manage; decisions go to the explorer; pushes carry ids only', async () => {
      const owner = await signUp('club');
      const manager = await signUp('club');
      const noPerm = await signUp('club');
      const club = await makeClub(owner);
      await addManager(owner, club.clubId, manager, ['bookings.manage']);
      await addManager(owner, club.clubId, noPerm, ['activities.manage']);
      const explorer = await signUp();
      await request(http).patch('/v1/me').set(explorer.auth).send({ phone: PHONE }).expect(200);
      const explorerToken = await register(explorer);
      await register(manager);
      const { sessionId } = await makeSession(owner, club, { title: 'Night climb' });

      const booking = BookingView.parse((await book(explorer, sessionId).expect(201)).body);
      expect(await types(owner)).toEqual(['booking.requested']);
      expect(await types(manager)).toEqual(['booking.requested']);
      expect(await types(noPerm)).toEqual([]);
      expect(await types(explorer)).toEqual([]);

      await request(http).post(`/v1/bookings/${booking.id}/approve`).set(manager.auth).expect(200);
      const approved = (await list(explorer.auth)).data[0]!;
      expect(approved).toMatchObject({ type: 'booking.approved', title: 'Booking approved', body: 'Night climb', data: { bookingId: booking.id, sessionId } });
      expect(await types(manager)).toEqual(['booking.requested']); // the approver is not told about their own action

      push.sent.length = 0;
      expect((await relay()).published).toBeGreaterThanOrEqual(2);
      const toExplorer = push.sent.filter((m) => m.to === explorerToken);
      expect(toExplorer.map((m) => m.data.type)).toEqual(['booking.approved']);
      expect(toExplorer[0]!.data).toMatchObject({ bookingId: booking.id, notificationId: approved.id });
      const everything = JSON.stringify([push.sent, (await pool.query('SELECT title, body, data FROM notifications')).rows]);
      expect(everything).not.toContain(PHONE);
      expect(everything).not.toMatch(/@example\.com/);
      expect(await relay()).toMatchObject({ claimed: 0 }); // nothing left, nothing sent twice
    });

    it('a rolled-back change leaves no notification and no outbox message', async () => {
      const owner = await signUp('club');
      const club = await makeClub(owner);
      const explorer = await signUp();
      const { sessionId } = await makeSession(owner, club);
      await book(explorer, sessionId).expect(201);
      const [n, o] = [await notificationCount(), await outboxCount()];
      expect(problem(await book(explorer, sessionId).expect(409)).code).toBe('BOOKING_EXISTS');
      expect([await notificationCount(), await outboxCount()]).toEqual([n, o]);
    });

    it('cancellations: by the explorer to staff, by the club to the explorer', async () => {
      const owner = await signUp('club');
      const club = await makeClub(owner);
      const [a, b] = [await signUp(), await signUp()];
      const { sessionId } = await makeSession(owner, club);
      const ba = BookingView.parse((await book(a, sessionId).expect(201)).body);
      const bb = BookingView.parse((await book(b, sessionId).expect(201)).body);
      await request(http).post(`/v1/bookings/${ba.id}/cancel`).set(a.auth).send({}).expect(200);
      await request(http).post(`/v1/bookings/${bb.id}/cancel`).set(owner.auth).send({ reason: 'Wall closed' }).expect(200);
      expect(await types(owner)).toEqual(['booking.cancelled', 'booking.requested', 'booking.requested']);
      expect(await types(a)).toEqual([]);
      expect(await types(b)).toEqual(['booking.cancelled']);
    });
  });

  describe('waitlist and session notifications', () => {
    it('every offer path notifies exactly the person offered', async () => {
      const owner = await signUp('club');
      const club = await makeClub(owner);
      const [a, b, c] = [await signUp(), await signUp(), await signUp()];
      const { sessionId } = await makeSession(owner, club, { capacity: 1 });
      const ba = BookingView.parse((await book(a, sessionId).expect(201)).body);
      const eb = WaitlistEntryView.parse((await request(http).post(`/v1/sessions/${sessionId}/waitlist-entries`).set(b.auth).expect(201)).body);
      const ec = WaitlistEntryView.parse((await request(http).post(`/v1/sessions/${sessionId}/waitlist-entries`).set(c.auth).expect(201)).body);

      await request(http).post(`/v1/bookings/${ba.id}/cancel`).set(a.auth).send({}).expect(200); // automatic offer to b
      expect(await types(b)).toEqual(['waitlist.offered']);
      expect((await list(b.auth)).data[0]!.data).toMatchObject({ entryId: eb.id, sessionId });
      expect(await types(c)).toEqual([]);

      await request(http).post(`/v1/waitlist-entries/${eb.id}/decline`).set(b.auth).expect(200); // passes to c
      expect(await types(c)).toEqual(['waitlist.offered']);
      expect(await types(b)).toEqual(['waitlist.offered']);

      // A manual offer (after a seat returned to the pool while the club was unverified).
      await request(http).post(`/v1/waitlist-entries/${ec.id}/decline`).set(c.auth).expect(200);
      const d = await signUp();
      await book(d, sessionId).expect(201);
      const e = await signUp();
      const ee = WaitlistEntryView.parse((await request(http).post(`/v1/sessions/${sessionId}/waitlist-entries`).set(e.auth).expect(201)).body);
      await pool.query(`UPDATE activity_sessions SET capacity = 2 WHERE id = $1`, [sessionId]); // a free seat, not offered automatically
      await request(http).post(`/v1/waitlist-entries/${ee.id}/offer`).set(owner.auth).expect(200);
      expect(await types(e)).toEqual(['waitlist.offered']);
    });

    it('a session cancellation tells each booker and waiting person once; moving it tells bookers', async () => {
      const owner = await signUp('club');
      const club = await makeClub(owner);
      const [a, b, w] = [await signUp(), await signUp(), await signUp()];
      const moved = await makeSession(owner, club, { capacity: 5 });
      await book(a, moved.sessionId).expect(201);
      await request(http).patch(`/v1/sessions/${moved.sessionId}`).set(owner.auth).send({ capacity: 6 }).expect(200);
      expect(await types(a)).toEqual([]); // capacity is not news
      const startsAt = new Date(Date.now() + 72 * 3_600_000).toISOString();
      await request(http).patch(`/v1/sessions/${moved.sessionId}`).set(owner.auth).send({ startsAt, endsAt: new Date(Date.parse(startsAt) + 3_600_000).toISOString() }).expect(200);
      expect(await types(a)).toEqual(['session.changed']);

      const { sessionId } = await makeSession(owner, club, { capacity: 2 });
      const ba = BookingView.parse((await book(a, sessionId).expect(201)).body);
      await book(b, sessionId).expect(201);
      await request(http).post(`/v1/bookings/${ba.id}/approve`).set(owner.auth).expect(200);
      await request(http).post(`/v1/sessions/${sessionId}/waitlist-entries`).set(w.auth).expect(201);
      await request(http).post(`/v1/sessions/${sessionId}/cancel`).set(owner.auth).send({ reason: 'Storm warning' }).expect(200);
      expect((await types(a)).filter((t) => t === 'session.cancelled')).toHaveLength(1);
      expect(await types(b)).toEqual(['session.cancelled']);
      expect(await types(w)).toEqual(['session.cancelled']);
      expect((await types(a)).filter((t) => t === 'booking.cancelled')).toHaveLength(0);
    });
  });

  describe('reminders (BR-NTF-3)', () => {
    it('24 h and 2 h reminders, once each, also with concurrent sweeps; late approvals skip the earlier one', async () => {
      const owner = await signUp('club');
      const club = await makeClub(owner);
      const [early, late] = [await signUp(), await signUp()];
      const { sessionId } = await makeSession(owner, club, { startsInHours: 20, title: 'Morning run' });
      const be = BookingView.parse((await book(early, sessionId).expect(201)).body);
      const bl = BookingView.parse((await book(late, sessionId).expect(201)).body);
      await request(http).post(`/v1/bookings/${be.id}/approve`).set(owner.auth).expect(200);
      await request(http).post(`/v1/bookings/${bl.id}/approve`).set(owner.auth).expect(200);
      await pool.query(`UPDATE bookings SET decided_at = now() - interval '2 days' WHERE id = $1`, [be.id]);

      const sweeper = app.get(RemindersSweeper);
      await Promise.all([sweeper.run(), sweeper.run(), sweeper.run()]);
      const reminders = async (who: Account) => (await list(who.auth, { limit: '100' })).data.filter((n) => n.type === 'activity.reminder');
      expect((await reminders(early)).map((n) => n.body)).toEqual(['Your session starts within 24 hours.']);
      expect(await reminders(late)).toEqual([]); // approved inside the 24-hour window

      await pool.query(`UPDATE activity_sessions SET starts_at = now() + interval '90 minutes', ends_at = now() + interval '150 minutes' WHERE id = $1`, [sessionId]);
      await sweeper.run();
      await sweeper.run();
      expect((await reminders(early)).map((n) => n.body)).toEqual(['Your session starts within 2 hours.', 'Your session starts within 24 hours.']);
      expect(await reminders(late)).toEqual([]); // approved after the 2-hour mark too (decided_at is recent)

      // A reminder queued before the session was cancelled is not pushed.
      const tokenEarly = await register(early);
      await request(http).post(`/v1/sessions/${sessionId}/cancel`).set(owner.auth).send({ reason: 'Ill instructor' }).expect(200);
      push.sent.length = 0;
      await relay();
      const pushed = push.sent.filter((m) => m.to === tokenEarly).map((m) => m.data.type);
      expect(pushed).toContain('session.cancelled');
      expect(pushed).not.toContain('activity.reminder');
    });
  });

  describe('the notifications API', () => {
    it('lists newest first with the unread count; read, read-all and dismiss are the caller’s own', async () => {
      const owner = await signUp('club');
      const club = await makeClub(owner);
      const other = await signUp('club');
      for (let i = 0; i < 3; i++) {
        const { sessionId } = await makeSession(owner, club);
        await book(await signUp(), sessionId).expect(201);
      }
      const page1 = await list(owner.auth, { limit: '2' });
      expect(page1.unreadCount).toBe(3);
      expect(page1.data).toHaveLength(2);
      const page2 = await list(owner.auth, { limit: '2', cursor: page1.page.nextCursor! });
      expect(page2.data).toHaveLength(1);
      const [first] = page1.data;

      await request(http).post(`/v1/notifications/${first!.id}/read`).set(other.auth).expect(404);
      await request(http).delete(`/v1/notifications/${first!.id}`).set(other.auth).expect(404);
      const read = NotificationView.parse((await request(http).post(`/v1/notifications/${first!.id}/read`).set(owner.auth).expect(200)).body);
      const again = NotificationView.parse((await request(http).post(`/v1/notifications/${first!.id}/read`).set(owner.auth).expect(200)).body);
      expect(again.readAt).toBe(read.readAt);
      expect((await list(owner.auth, { unread: 'true' })).data.map((n) => n.id)).not.toContain(first!.id);
      expect(MarkAllReadResult.parse((await request(http).post('/v1/notifications/read-all').set(owner.auth).expect(200)).body)).toEqual({ markedRead: 2, unreadCount: 0 });
      await request(http).delete(`/v1/notifications/${first!.id}`).set(owner.auth).expect(204);
      expect((await list(owner.auth)).data).toHaveLength(2);
      await request(http).get('/v1/notifications').expect(401);
    });

    it('push devices: tokens rebind, are never returned, and DeviceNotRegistered disables them until re-registered', async () => {
      const [a, b] = [await signUp(), await signUp()];
      const shared = token();
      const device = PushDeviceView.parse((await request(http).post('/v1/push-devices').set(a.auth).send({ expoPushToken: shared, platform: 'android' }).expect(200)).body);
      expect(JSON.stringify(device)).not.toContain(shared);
      await request(http).post('/v1/push-devices').set(b.auth).send({ expoPushToken: shared, platform: 'android' }).expect(200);
      expect((await pool.query('SELECT user_id FROM push_devices WHERE expo_push_token = $1', [shared])).rows).toEqual([{ user_id: b.id }]);
      await request(http).delete(`/v1/push-devices/${device.id}`).set(a.auth).expect(404);
      await request(http).post('/v1/push-devices').set(a.auth).send({ expoPushToken: 'not-a-token', platform: 'ios' }).expect(400);

      // Expo says the token is gone: the device is disabled, and pushes skip it.
      const owner = await signUp('club');
      const club = await makeClub(owner);
      const { sessionId } = await makeSession(owner, club);
      const booking = BookingView.parse((await book(b, sessionId).expect(201)).body);
      push.tickets.set(shared, { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } });
      await request(http).post(`/v1/bookings/${booking.id}/approve`).set(owner.auth).expect(200);
      await relay();
      const status = async () => (await pool.query('SELECT disabled_at IS NOT NULL AS disabled FROM push_devices WHERE expo_push_token = $1', [shared])).rows[0].disabled;
      expect(await status()).toBe(true);
      push.tickets.delete(shared);
      push.sent.length = 0;
      await request(http).post(`/v1/bookings/${booking.id}/cancel`).set(owner.auth).send({ reason: 'Moved indoors' }).expect(200);
      await relay();
      expect(push.sent.filter((m) => m.to === shared)).toEqual([]);
      const back = PushDeviceView.parse((await request(http).post('/v1/push-devices').set(b.auth).send({ expoPushToken: shared, platform: 'android' }).expect(200)).body);
      expect(back.enabled).toBe(true);
      await request(http).delete(`/v1/push-devices/${back.id}`).set(b.auth).expect(204);
    });
  });

  describe('announcements (BR-ATT-3)', () => {
    it('reach approved participants only, with the text; staff without bookings.manage are refused', async () => {
      const owner = await signUp('club');
      const noPerm = await signUp('club');
      const club = await makeClub(owner);
      await addManager(owner, club.clubId, noPerm, ['activities.manage']);
      const [approved, pending] = [await signUp(), await signUp()];
      const { sessionId } = await makeSession(owner, club);
      const ba = BookingView.parse((await book(approved, sessionId).expect(201)).body);
      await book(pending, sessionId).expect(201);
      await request(http).post(`/v1/bookings/${ba.id}/approve`).set(owner.auth).expect(200);

      const sent = AnnouncementView.parse(
        (await request(http).post(`/v1/sessions/${sessionId}/announcements`).set(owner.auth).send({ message: 'Bring warm clothes.' }).expect(201)).body,
      );
      expect(sent.recipientCount).toBe(1);
      const received = (await list(approved.auth)).data.find((n) => n.type === 'announcement')!;
      expect(received).toMatchObject({ body: 'Bring warm clothes.', data: { announcementId: sent.id, sessionId } });
      expect((await types(pending)).includes('announcement')).toBe(false);

      await request(http).post(`/v1/sessions/${sessionId}/announcements`).set(noPerm.auth).send({ message: 'Hi' }).expect(403);
      await request(http).post(`/v1/sessions/${sessionId}/announcements`).set(approved.auth).send({ message: 'Hi' }).expect(403);
      await request(http).post(`/v1/sessions/${sessionId}/announcements`).set(owner.auth).send({ message: 'x'.repeat(501) }).expect(400);
      await request(http).post(`/v1/sessions/${randomUUID()}/announcements`).set(owner.auth).send({ message: 'Hi' }).expect(404);
      await request(http).post(`/v1/sessions/${sessionId}/cancel`).set(owner.auth).send({ reason: 'Closed' }).expect(200);
      expect(problem(await request(http).post(`/v1/sessions/${sessionId}/announcements`).set(owner.auth).send({ message: 'Hi' }).expect(409)).code).toBe('SESSION_INVALID_STATE');
    });
  });

  describe('decisions from earlier milestones', () => {
    it('verification and moderation decisions notify the club owner and the uploader', async () => {
      const admin = await signUp();
      await pool.query(`UPDATE users SET account_type = 'admin' WHERE id = $1`, [admin.id]);
      const owner = await signUp('club');
      const club = await makeClub(owner);
      const { rows } = await pool.query<{ id: string }>(`INSERT INTO club_verification_requests (club_id, submitted_by) VALUES ($1, $2) RETURNING id`, [club.clubId, owner.id]);
      await request(http).post(`/v1/admin/verification-requests/${rows[0]!.id}/approve`).set(admin.auth).send({}).expect(200);
      expect((await list(owner.auth)).data[0]).toMatchObject({ type: 'verification.decided', title: 'Your club is verified', data: { clubId: club.clubId } });

      const explorer = await signUp();
      const media = await pool.query<{ id: string }>(
        `INSERT INTO media (owner_user_id, purpose, kind, content_type, size_bytes, storage_key, status, upload_expires_at)
         VALUES ($1, 'avatar', 'image', 'image/png', 100, 'media/' || gen_random_uuid(), 'pending_moderation', now()) RETURNING id`,
        [explorer.id],
      );
      const kase = await pool.query<{ id: string }>(`INSERT INTO moderation_cases (media_id, kind) VALUES ($1, 'initial') RETURNING id`, [media.rows[0]!.id]);
      await request(http).post(`/v1/admin/moderation-cases/${kase.rows[0]!.id}/reject`).set(admin.auth).send({ reason: 'Not a photo of you' }).expect(200);
      expect((await list(explorer.auth)).data[0]).toMatchObject({ type: 'moderation.decided', title: 'Image rejected', body: 'Your profile photo' });
      expect(await types(admin)).toEqual([]);

      // The appeal returns it to the queue; its decision is news too.
      await pool.query(`UPDATE media SET status = 'pending_moderation' WHERE id = $1`, [media.rows[0]!.id]);
      const appeal = await pool.query<{ id: string }>(`INSERT INTO moderation_cases (media_id, kind, appeal_statement) VALUES ($1, 'appeal', 'It is me') RETURNING id`, [media.rows[0]!.id]);
      await request(http).post(`/v1/admin/moderation-cases/${appeal.rows[0]!.id}/approve`).set(admin.auth).send({}).expect(200);
      expect((await list(explorer.auth)).data[0]).toMatchObject({ type: 'moderation.decided', title: 'Image approved' });

      // Club media: whoever holds the permission that governs it hears about it.
      const activitiesManager = await signUp('club');
      const profileEditor = await signUp('club');
      await addManager(owner, club.clubId, activitiesManager, ['activities.manage']);
      await addManager(owner, club.clubId, profileEditor, ['club.profile']);
      const cover = await pool.query<{ id: string }>(
        `INSERT INTO media (owner_user_id, owner_club_id, purpose, kind, content_type, size_bytes, storage_key, status, upload_expires_at)
         VALUES ($1, $2, 'activity_cover', 'image', 'image/png', 100, 'media/' || gen_random_uuid(), 'pending_moderation', now()) RETURNING id`,
        [owner.id, club.clubId],
      );
      const coverCase = await pool.query<{ id: string }>(`INSERT INTO moderation_cases (media_id, kind) VALUES ($1, 'initial') RETURNING id`, [cover.rows[0]!.id]);
      await request(http).post(`/v1/admin/moderation-cases/${coverCase.rows[0]!.id}/approve`).set(admin.auth).send({}).expect(200);
      expect(await types(activitiesManager)).toEqual(['moderation.decided']);
      expect(await types(profileEditor)).toEqual([]);
    });
  });

  it('a device can be unregistered while the account awaits deletion (sign-out)', async () => {
    const leaving = await signUp();
    const expoPushToken = token();
    const device = PushDeviceView.parse((await request(http).post('/v1/push-devices').set(leaving.auth).send({ expoPushToken, platform: 'ios' }).expect(200)).body);
    await request(http).post('/v1/me/deletion').set(leaving.auth).send({ password: PASSWORD }).expect(200);
    await request(http).get('/v1/notifications').set(leaving.auth).expect(403); // the restricted session stays restricted
    await request(http).delete(`/v1/push-devices/${device.id}`).set(leaving.auth).expect(204);
  });

  it('a moved session is reminded of again; housekeeping prunes old keys and inbox records', async () => {
    const owner = await signUp('club');
    const club = await makeClub(owner);
    const explorer = await signUp();
    const { sessionId } = await makeSession(owner, club, { startsInHours: 20 });
    const booking = BookingView.parse((await book(explorer, sessionId).expect(201)).body);
    await request(http).post(`/v1/bookings/${booking.id}/approve`).set(owner.auth).expect(200);
    await pool.query(`UPDATE bookings SET decided_at = now() - interval '3 days' WHERE id = $1`, [booking.id]);
    const sweeper = app.get(RemindersSweeper);
    await sweeper.run();
    await pool.query(`UPDATE activity_sessions SET starts_at = starts_at + interval '1 hour', ends_at = ends_at + interval '1 hour' WHERE id = $1`, [sessionId]);
    await sweeper.run();
    const reminders = (await list(explorer.auth, { limit: '100' })).data.filter((n) => n.type === 'activity.reminder');
    expect(reminders).toHaveLength(2);

    await pool.query(`INSERT INTO notification_keys (key, created_at) VALUES ('reminder:24h:old', now() - interval '40 days')`);
    await relay();
    await pool.query(`UPDATE outbox.inbox SET processed_at = processed_at - ${8 * 24 * 3_600_000}`);
    const pruned = await sweeper.housekeeping();
    expect(pruned.keys).toBe(1);
    expect(pruned.inbox).toBeGreaterThan(0);
    expect((await pool.query(`SELECT count(*)::int AS n FROM notification_keys WHERE key = 'reminder:24h:old'`)).rows[0].n).toBe(0);
    expect((await pool.query('SELECT count(*)::int AS n FROM notification_keys')).rows[0].n).toBeGreaterThanOrEqual(2);
  });

  it('announcements are rate-limited per account', async () => {
    const limited = await createTestApp({ ANNOUNCEMENT_RATE_LIMIT_PER_HOUR: '1' });
    try {
      const owner = await signUp('club');
      const club = await makeClub(owner);
      const { sessionId } = await makeSession(owner, club);
      const send = () => request(limited.getHttpServer()).post(`/v1/sessions/${sessionId}/announcements`).set(owner.auth).send({ message: 'Hi' });
      await send().expect(201);
      expect(problem(await send().expect(429)).code).toBe('RATE_LIMITED');
    } finally {
      await limited.close();
    }
  });

  it('anonymization removes the deleted user’s notifications and devices', async () => {
    const owner = await signUp('club');
    const club = await makeClub(owner);
    const leaver = await signUp();
    await register(leaver);
    const { sessionId } = await makeSession(owner, club);
    const booking = BookingView.parse((await book(leaver, sessionId).expect(201)).body);
    await request(http).post(`/v1/bookings/${booking.id}/approve`).set(owner.auth).expect(200);
    await request(http).post('/v1/me/deletion').set(leaver.auth).send({ password: PASSWORD }).expect(200);
    await pool.query(`UPDATE users SET deletion_requested_at = now() - interval '30 days' WHERE id = $1`, [leaver.id]);
    await app.get(AccountsService).anonymizeDueAccounts();
    const left = await pool.query(
      `SELECT (SELECT count(*)::int FROM notifications WHERE recipient_user_id = $1) AS n, (SELECT count(*)::int FROM push_devices WHERE user_id = $1) AS d`,
      [leaver.id],
    );
    expect(left.rows[0]).toEqual({ n: 0, d: 0 });
    expect((await types(owner)).filter((t) => t === 'booking.cancelled')).toHaveLength(1); // the club hears about the freed seat
  });
});

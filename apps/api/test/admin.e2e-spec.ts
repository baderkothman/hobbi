import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { InMemoryMailTransport } from '@nestjs/mail';
import {
  AdminActivityPage,
  AdminActivitySummary,
  AdminClubView,
  AdminDashboard,
  AdminReportPage,
  AdminReportView,
  AdminUserPage,
  AdminUserView,
  AuditLogPage,
  BookingView,
  ConversationView,
  MessagePage,
  MessageView,
  NotificationPage,
  PlatformStats,
  ProblemDetails,
  REALTIME_NAMESPACE,
  ReportReceipt,
} from '@hobbi/validation';
import type { Pool } from 'pg';
import { io } from 'socket.io-client';
import request from 'supertest';
import { PG_POOL } from '../src/database/database.module.js';
import { MailTransportHolder } from '../src/infrastructure/mail/mail.module.js';
import { type Account, type Auth, bookingFixtures, PASSWORD } from './support/booking-fixtures.js';
import { clearOutbox } from './support/test-database.js';
import { createTestApp } from './support/test-app.js';

const problem = (res: request.Response) => ProblemDetails.parse(res.body);
const REASON = { reason: 'Breaks the community guidelines.' };

describe('Administration (M13)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<NestExpressApplication['getHttpServer']>;
  let pool: Pool;
  let mail: InMemoryMailTransport;
  let base: string;
  let admin: Account;
  const fx = bookingFixtures(() => ({ http, pool, mail }));
  const { signUp, makeClub, makeSession, addManager, book } = fx;

  const get = (path: string, query: Record<string, string> = {}, auth: Auth = admin.auth) => request(http).get(path).query(query).set(auth);
  const post = (path: string, body: Record<string, unknown> = REASON, auth: Auth = admin.auth) => request(http).post(path).set(auth).send(body);
  const notifications = async (who: Account) =>
    NotificationPage.parse((await request(http).get('/v1/notifications').query({ limit: '100' }).set(who.auth).expect(200)).body).data;
  const auditRows = async (action: string, targetId: string) =>
    (await pool.query<{ request_id: string | null; metadata: Record<string, unknown> }>('SELECT request_id, metadata FROM audit_logs WHERE action = $1 AND target_id = $2', [action, targetId])).rows;
  const makeAdmin = async (name = 'Admin') => {
    const account = await signUp('explorer', name);
    await pool.query(`UPDATE users SET account_type = 'admin' WHERE id = $1`, [account.id]);
    return account;
  };
  /** An approved image owned by a person, or by a club, inserted directly (M2 covers uploads). */
  const approvedImage = async (ownerUserId: string, purpose: 'avatar' | 'club_logo', ownerClubId: string | null = null) => {
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO media (owner_user_id, owner_club_id, purpose, kind, content_type, size_bytes, storage_key, status, upload_expires_at)
       VALUES ($1, $2, $3, 'image', 'image/jpeg', 100, $4, 'approved', now()) RETURNING id`,
      [ownerUserId, ownerClubId, purpose, `media/test/${randomUUID()}.jpg`],
    );
    return rows[0]!.id;
  };
  const conversationWith = async (from: Account, body: Record<string, string>) =>
    ConversationView.parse((await request(http).post('/v1/conversations').set(from.auth).send(body).expect(200)).body);
  const say = async (from: Account, conversationId: string, text: string) =>
    MessageView.parse((await request(http).post(`/v1/conversations/${conversationId}/messages`).set(from.auth).send({ clientMessageId: randomUUID(), body: text }).expect(201)).body);
  const report = async (who: Account, targetType: string, targetId: string) =>
    ReportReceipt.parse((await request(http).post('/v1/reports').set(who.auth).send({ targetType, targetId, reason: 'harassment' }).expect(201)).body);

  beforeAll(async () => {
    app = await createTestApp();
    await app.listen(0, '127.0.0.1');
    http = app.getHttpServer();
    base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    pool = app.get(PG_POOL);
    mail = app.get(MailTransportHolder).transport as InMemoryMailTransport;
    await pool.query('TRUNCATE users, clubs, audit_logs CASCADE');
    await clearOutbox(pool);
    admin = await makeAdmin();
  });
  afterAll(async () => {
    await pool.query('TRUNCATE users, clubs, audit_logs CASCADE');
    await clearOutbox(pool);
    await app.close();
  });

  it('every admin route needs an admin (BR-ADM-1)', async () => {
    const [explorer, clubAccount] = [await signUp('explorer', 'E'), await signUp('club', 'C')];
    const routes = ['/v1/admin/dashboard', '/v1/admin/stats?from=2027-01-01&to=2027-01-02', '/v1/admin/users', '/v1/admin/clubs', '/v1/admin/activities', '/v1/admin/reports', '/v1/admin/audit-logs'];
    for (const path of routes) {
      await request(http).get(path).expect(401);
      await request(http).get(path).set(explorer.auth).expect(403);
      await request(http).get(path).set(clubAccount.auth).expect(403);
    }
    await post(`/v1/admin/users/${explorer.id}/suspend`, REASON, clubAccount.auth).expect(403);
    await post(`/v1/admin/clubs/${randomUUID()}/suspend`, REASON, explorer.auth).expect(403);
  });

  describe('users (BR-ACC-7, BR-ADM-5)', () => {
    it('lists, filters and views users; each detailed view is audit-logged', async () => {
      const zed = await signUp('explorer', 'Zed Unique');
      await request(http).patch('/v1/me').set(zed.auth).send({ phone: '+36301112233', city: 'Pécs' }).expect(200);
      const found = AdminUserPage.parse((await get('/v1/admin/users', { q: 'zed uni' }).expect(200)).body);
      expect(found.data.map((u) => u.id)).toEqual([zed.id]);
      const byEmail = AdminUserPage.parse((await get('/v1/admin/users', { q: zed.email.slice(0, 10) }).expect(200)).body);
      expect(byEmail.data.map((u) => u.id)).toContain(zed.id);
      const admins = AdminUserPage.parse((await get('/v1/admin/users', { accountType: 'admin' }).expect(200)).body);
      expect(admins.data.every((u) => u.accountType === 'admin')).toBe(true);
      expect(AdminUserPage.parse((await get('/v1/admin/users', { q: '%_' }).expect(200)).body).data).toEqual([]);

      const view = AdminUserView.parse((await get(`/v1/admin/users/${zed.id}`).set('X-Request-Id', 'req-view-1').expect(200)).body);
      expect(view).toMatchObject({ email: zed.email, phone: '+36301112233', city: 'Pécs', dateOfBirth: '1990-03-04', staffOf: [], bookingCount: 0 });
      expect(await auditRows('admin.user.viewed', zed.id)).toEqual([expect.objectContaining({ request_id: 'req-view-1' })]);
      await get(`/v1/admin/users/${randomUUID()}`).expect(404);
    });

    it('suspension ends sign-ins and sockets, hides the person and their avatar, and restore brings them back', async () => {
      const [sam, viewer] = [await signUp('explorer', 'Sam'), await signUp('explorer', 'Viewer')];
      const avatar = await approvedImage(sam.id, 'avatar');
      await pool.query('UPDATE user_profiles SET avatar_media_id = $1 WHERE user_id = $2', [avatar, sam.id]);
      const convo = await conversationWith(viewer, { userId: sam.id });
      await say(viewer, convo.id, 'hi');
      await request(http).get(`/v1/media/${avatar}`).set(viewer.auth).expect(200);

      const socket = io(`${base}${REALTIME_NAMESPACE}`, { transports: ['websocket'], auth: { token: sam.auth.Authorization!.slice(7) }, reconnection: false, forceNew: true });
      await new Promise<void>((resolve, reject) => {
        socket.once('connect', () => resolve());
        socket.once('connect_error', reject);
      });
      const revoked = new Promise<unknown>((resolve) => socket.once('session.revoked', (e: { data: unknown }) => resolve(e.data)));

      await post(`/v1/admin/users/${sam.id}/suspend`, {}).expect(400); // a reason is required
      const suspended = AdminUserView.parse((await post(`/v1/admin/users/${sam.id}/suspend`).expect(200)).body);
      expect(suspended.status).toBe('suspended');
      expect(await revoked).toEqual({ reason: 'suspended' });
      socket.close();
      await request(http).get('/v1/me').set(sam.auth).expect(401);
      expect((await request(http).post('/v1/auth/login').send({ email: sam.email, password: PASSWORD, client: 'native' })).status).not.toBe(200);
      await request(http).get(`/v1/users/${sam.id}`).set(viewer.auth).expect(404);
      await request(http).get(`/v1/media/${avatar}`).set(viewer.auth).expect(404);
      expect(ConversationView.parse((await request(http).get(`/v1/conversations/${convo.id}`).set(viewer.auth).expect(200)).body)).toMatchObject({ canSend: false });
      expect(mail.mails.some((m) => m.to.some((a) => a.address === sam.email) && m.subject.includes('suspended') && m.text?.includes(REASON.reason))).toBe(true);
      expect(problem(await post(`/v1/admin/users/${sam.id}/suspend`).expect(409)).code).toBe('USER_INVALID_STATE');

      const restored = AdminUserView.parse((await post(`/v1/admin/users/${sam.id}/restore`).expect(200)).body);
      expect(restored).toMatchObject({ status: 'active', suspendedAt: null });
      await request(http).post('/v1/auth/login').send({ email: sam.email, password: PASSWORD, client: 'native' }).expect(200);
      await request(http).get(`/v1/users/${sam.id}`).set(viewer.auth).expect(200);
      await request(http).get(`/v1/media/${avatar}`).set(viewer.auth).expect(200);
      expect(problem(await post(`/v1/admin/users/${sam.id}/restore`).expect(409)).code).toBe('USER_INVALID_STATE');
      expect((await auditRows('admin.user.suspended', sam.id))[0]!.metadata).toMatchObject({ reason: REASON.reason, previousStatus: 'active' });
      expect(await auditRows('admin.user.restored', sam.id)).toHaveLength(1);
    });

    it('admins cannot be suspended, and a refused action leaves no audit record (BR-ADM-5, BR-ADM-2)', async () => {
      const other = await makeAdmin('Other admin');
      for (const target of [admin.id, other.id]) {
        expect(problem(await post(`/v1/admin/users/${target}/suspend`).expect(403)).code).toBe('CANNOT_SUSPEND_ADMIN');
        expect(await auditRows('admin.user.suspended', target)).toEqual([]);
      }
      await post(`/v1/admin/users/${randomUUID()}/suspend`).expect(404);
    });

    it('restoring an account that had asked for deletion returns it to pending deletion', async () => {
      const leaving = await signUp('explorer', 'Leaving');
      await request(http).post('/v1/me/deletion').set(leaving.auth).send({ password: PASSWORD }).expect(200);
      await post(`/v1/admin/users/${leaving.id}/suspend`).expect(200);
      expect(AdminUserView.parse((await post(`/v1/admin/users/${leaving.id}/restore`).expect(200)).body).status).toBe('pending_deletion');
    });
  });

  describe('clubs (BR-CLB-9)', () => {
    it('suspension hides the club and its logo, keeps bookings, and notifies every staff member', async () => {
      const owner = await signUp('club', 'Owner');
      const club = await makeClub(owner);
      const manager = await signUp('club', 'Manager');
      await addManager(owner, club.clubId, manager, ['bookings.manage']);
      const { sessionId } = await makeSession(owner, club);
      const explorer = await signUp('explorer', 'Booker');
      const booking = BookingView.parse((await book(explorer, sessionId).expect(201)).body);
      await request(http).post(`/v1/bookings/${booking.id}/approve`).set(owner.auth).expect(200);
      const logo = await approvedImage(owner.id, 'club_logo', club.clubId);
      await request(http).get(`/v1/media/${logo}`).set(explorer.auth).expect(200);

      const view = AdminClubView.parse((await post(`/v1/admin/clubs/${club.clubId}/suspend`).expect(200)).body);
      expect(view).toMatchObject({ status: 'suspended', owner: { id: owner.id }, managerCount: 1 });
      await request(http).get(`/v1/clubs/${club.clubId}`).set(explorer.auth).expect(404);
      await request(http).get(`/v1/clubs/${club.clubId}`).set(owner.auth).expect(200); // staff still see it
      await request(http).get(`/v1/media/${logo}`).set(explorer.auth).expect(404);
      await book(await signUp('explorer', 'Late'), sessionId).expect((res) => expect([404, 422]).toContain(res.status));
      expect((await pool.query('SELECT status FROM bookings WHERE id = $1', [booking.id])).rows[0]).toEqual({ status: 'approved' });
      for (const who of [owner, manager]) {
        expect((await notifications(who)).find((n) => n.type === 'club.suspended')).toMatchObject({ body: expect.stringContaining(REASON.reason), data: { clubId: club.clubId } });
      }
      expect(problem(await post(`/v1/admin/clubs/${club.clubId}/suspend`).expect(409)).code).toBe('CLUB_INVALID_STATE');

      await post(`/v1/admin/clubs/${club.clubId}/restore`).expect(200);
      await request(http).get(`/v1/clubs/${club.clubId}`).set(explorer.auth).expect(200);
      await request(http).get(`/v1/media/${logo}`).set(explorer.auth).expect(200);
      expect((await notifications(manager)).some((n) => n.type === 'club.restored')).toBe(true);
      expect(problem(await post(`/v1/admin/clubs/${club.clubId}/restore`).expect(409)).code).toBe('CLUB_INVALID_STATE');
      const listed = (await get('/v1/admin/clubs', { q: view.name.slice(0, 8) }).expect(200)).body as { data: { id: string }[] };
      expect(listed.data.map((c) => c.id)).toContain(club.clubId);
    });
  });

  describe('activities (BR-ACT-3)', () => {
    it('unpublishes and locks an activity, keeping bookings; the club cannot republish it', async () => {
      const owner = await signUp('club', 'Owner');
      const club = await makeClub(owner);
      const { activityId } = await makeSession(owner, club);
      const unpublished = AdminActivitySummary.parse((await post(`/v1/admin/activities/${activityId}/unpublish`).expect(200)).body);
      expect(unpublished).toMatchObject({ status: 'unpublished', unpublishedByAdmin: true, club: { id: club.clubId } });
      expect(problem(await request(http).post(`/v1/activities/${activityId}/publish`).set(owner.auth).expect(422)).code).toBe('ACTIVITY_LOCKED_BY_ADMIN');
      expect((await notifications(owner)).find((n) => n.type === 'activity.unpublished')).toMatchObject({ data: { activityId } });
      expect(problem(await post(`/v1/admin/activities/${activityId}/unpublish`).expect(409)).code).toBe('ACTIVITY_INVALID_STATE');
      const locked = AdminActivityPage.parse((await get('/v1/admin/activities', { unpublishedByAdmin: 'true', clubId: club.clubId }).expect(200)).body);
      expect(locked.data.map((a) => a.id)).toEqual([activityId]);
    });
  });

  describe('reports (BR-SAF-2..4)', () => {
    it('queues, shows and dismisses reports; a dismissal lets the reporter report again', async () => {
      const [rep, target] = [await signUp('explorer', 'Reporter'), await signUp('explorer', 'Target')];
      const filed = await report(rep, 'user', target.id);
      const queue = AdminReportPage.parse((await get('/v1/admin/reports', { targetType: 'user' }).expect(200)).body);
      expect(queue.data.map((r) => r.id)).toContain(filed.id);
      const shown = AdminReportView.parse((await get(`/v1/admin/reports/${filed.id}`).expect(200)).body);
      expect(shown).toMatchObject({ reporter: { id: rep.id }, target: { exists: true, label: 'Target', status: 'active' }, otherOpenReports: 0 });
      const dismissed = AdminReportView.parse((await post(`/v1/admin/reports/${filed.id}/dismiss`, { note: 'Not a violation.' }).expect(200)).body);
      expect(dismissed).toMatchObject({ status: 'dismissed', handledBy: admin.id, resolutionNote: 'Not a violation.' });
      expect(problem(await post(`/v1/admin/reports/${filed.id}/dismiss`, {}).expect(409)).code).toBe('REPORT_NOT_OPEN');
      await report(rep, 'user', target.id); // the open-report slot is free again
      const done = AdminReportPage.parse((await get('/v1/admin/reports', { status: 'dismissed' }).expect(200)).body);
      expect(done.data.map((r) => r.id)).toContain(filed.id);
    });

    it('removing a reported message hides it from participants, keeps it for review and actions every report', async () => {
      const [ann, bob, cid] = [await signUp('explorer', 'Ann'), await signUp('explorer', 'Bob'), await signUp('explorer', 'Cid')];
      const convo = await conversationWith(ann, { userId: bob.id });
      const bad = await say(ann, convo.id, 'nasty words');
      const first = await report(bob, 'message', bad.id);
      const viewed = AdminReportView.parse((await get(`/v1/admin/reports/${first.id}`).expect(200)).body);
      expect(viewed.target).toMatchObject({ exists: true, status: 'visible', messageBody: 'nasty words', ownerUserId: ann.id });
      expect(await auditRows('admin.report.message_viewed', bad.id)).toHaveLength(1);
      await request(http).get(`/v1/admin/reports/${first.id}`).set(cid.auth).expect(403);

      const annSocket = io(`${base}${REALTIME_NAMESPACE}`, { transports: ['websocket'], auth: { token: ann.auth.Authorization!.slice(7) }, reconnection: false, forceNew: true });
      await new Promise<void>((resolve, reject) => {
        annSocket.once('connect', () => resolve());
        annSocket.once('connect_error', reject);
      });
      const removedEvent = new Promise<unknown>((resolve) => annSocket.once('message.removed', (e: { data: unknown }) => resolve(e.data)));
      const result = AdminReportView.parse((await post(`/v1/admin/reports/${first.id}/remove-content`, { reason: 'Abusive.' }).expect(200)).body);
      expect(result).toMatchObject({ status: 'actioned', target: { status: 'removed', messageBody: 'nasty words' } });
      expect(await removedEvent).toEqual({ conversationId: convo.id, messageId: bad.id });
      annSocket.close();
      expect(await auditRows('admin.report.message_viewed', bad.id)).toHaveLength(1); // the removal itself logs no view
      for (const who of [ann, bob]) {
        const message = MessagePage.parse((await request(http).get(`/v1/conversations/${convo.id}/messages`).set(who.auth).expect(200)).body).data[0]!;
        expect(message).toMatchObject({ id: bad.id, removed: true, body: '' });
      }
      const notice = (await notifications(ann)).find((n) => n.type === 'content.removed')!;
      expect(notice).toMatchObject({ body: expect.stringContaining('Abusive.'), data: { messageId: bad.id } });
      expect(JSON.stringify(notice)).not.toContain(bob.id); // never the reporter (BR-SAF-4)
      await request(http).post('/v1/reports').set(bob.auth).send({ targetType: 'message', targetId: bad.id, reason: 'spam' }).expect(404);
      expect(problem(await post(`/v1/admin/reports/${first.id}/remove-content`, { reason: 'Again.' }).expect(409)).code).toBe('REPORT_NOT_OPEN');
    });

    it('removing reported media deletes it, and suspendAuthor suspends its owner; reported users and activities are suspended or unpublished', async () => {
      const [owner, rep] = [await signUp('explorer', 'Pic owner'), await signUp('explorer', 'Rep')];
      const image = await approvedImage(owner.id, 'avatar');
      const [r1, r2] = [await report(rep, 'media', image), await report(await signUp('explorer', 'Rep2'), 'media', image)];
      const done = AdminReportView.parse((await post(`/v1/admin/reports/${r1.id}/remove-content`, { reason: 'Explicit image.', suspendAuthor: true }).expect(200)).body);
      expect(done.target).toMatchObject({ exists: false, status: 'deleted' });
      expect((await pool.query('SELECT status FROM reports WHERE id = $1', [r2.id])).rows[0]).toEqual({ status: 'actioned' });
      expect((await pool.query('SELECT status FROM users WHERE id = $1', [owner.id])).rows[0]).toEqual({ status: 'suspended' });
      const audit = await auditRows('admin.report.content_removed', image);
      expect(audit[0]!.metadata).toMatchObject({ reportsActioned: 2, suspended: `user:${owner.id}` });

      const person = await signUp('explorer', 'Troll');
      const aboutPerson = await report(rep, 'user', person.id);
      await post(`/v1/admin/reports/${aboutPerson.id}/remove-content`).expect(200);
      expect((await pool.query('SELECT status FROM users WHERE id = $1', [person.id])).rows[0]).toEqual({ status: 'suspended' });

      const clubOwner = await signUp('club', 'Owner');
      const club = await makeClub(clubOwner);
      const { activityId } = await makeSession(clubOwner, club);
      const aboutActivity = await report(rep, 'activity', activityId);
      await post(`/v1/admin/reports/${aboutActivity.id}/remove-content`).expect(200);
      expect((await pool.query('SELECT status, unpublished_by_admin FROM activities WHERE id = $1', [activityId])).rows[0]).toEqual({ status: 'unpublished', unpublished_by_admin: true });
    });
  });

  describe('removal edge cases', () => {
    it('a repeat offender who is already suspended still has the content removed; so does a user reported after suspension', async () => {
      const [ann, bob] = [await signUp('explorer', 'Repeat'), await signUp('explorer', 'Victim')];
      const convo = await conversationWith(ann, { userId: bob.id });
      const [one, two] = [await say(ann, convo.id, 'first insult'), await say(ann, convo.id, 'second insult')];
      const [r1, r2] = [await report(bob, 'message', one.id), await report(bob, 'message', two.id)];
      await post(`/v1/admin/reports/${r1.id}/remove-content`, { reason: 'Abuse.', suspendAuthor: true }).expect(200);
      const second = AdminReportView.parse((await post(`/v1/admin/reports/${r2.id}/remove-content`, { reason: 'Abuse again.', suspendAuthor: true }).expect(200)).body);
      expect(second).toMatchObject({ status: 'actioned', target: { status: 'removed' } });
      expect((await auditRows('admin.report.content_removed', two.id))[0]!.metadata).toMatchObject({ suspended: null, alreadySuspended: true });

      const aboutSuspended = await report(bob, 'user', ann.id); // accepted: the account still exists
      expect(AdminReportView.parse((await post(`/v1/admin/reports/${aboutSuspended.id}/remove-content`).expect(200)).body).status).toBe('actioned');
    });

    it('a removal refused after its first writes rolls everything back (BR-ADM-2)', async () => {
      const otherAdmin = await makeAdmin('Admin with avatar');
      const image = await approvedImage(otherAdmin.id, 'avatar');
      const filed = await report(await signUp('explorer', 'Reporter'), 'media', image);
      expect(problem(await post(`/v1/admin/reports/${filed.id}/remove-content`, { reason: 'Test.', suspendAuthor: true }).expect(403)).code).toBe('CANNOT_SUSPEND_ADMIN');
      expect((await pool.query('SELECT status FROM media WHERE id = $1', [image])).rows[0]).toEqual({ status: 'approved' });
      expect((await pool.query('SELECT status FROM reports WHERE id = $1', [filed.id])).rows[0]).toEqual({ status: 'escalated' });
      expect(await auditRows('admin.report.content_removed', image)).toEqual([]);
      expect((await notifications(otherAdmin)).filter((n) => n.type === 'content.removed')).toEqual([]);
    });
  });

  describe('dashboard, statistics and audit log', () => {
    it('counts queues and totals without admins, and gives daily statistics', async () => {
      const dashboard = AdminDashboard.parse((await get('/v1/admin/dashboard').expect(200)).body);
      const { rows } = await pool.query<{ explorers: number }>(`SELECT count(*)::int AS explorers FROM users WHERE account_type = 'explorer' AND status <> 'deleted'`);
      expect(dashboard.totals.explorers).toBe(rows[0]!.explorers);
      expect(dashboard.totals.suspendedUsers).toBeGreaterThan(0);
      expect(dashboard.queues.reports).toBeGreaterThanOrEqual(0);

      const today = new Date().toISOString().slice(0, 10);
      const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
      const stats = PlatformStats.parse((await get('/v1/admin/stats', { from: yesterday, to: today }).expect(200)).body);
      expect(stats.days.map((d) => d.date)).toEqual([yesterday, today]);
      const day = stats.days[1]!;
      expect(day.newExplorers).toBeGreaterThan(0);
      expect(day.messagesSent).toBeGreaterThan(0);
      expect(day.reportsFiled).toBeGreaterThan(0);
      await get('/v1/admin/stats', { from: today, to: yesterday }).expect(400);
      await get('/v1/admin/stats', { from: '2025-01-01', to: '2026-06-01' }).expect(400);
    });

    it('lists the audit log newest first with filters and pages', async () => {
      const filtered = AuditLogPage.parse((await get('/v1/admin/audit-logs', { action: 'admin.user.suspended', limit: '1' }).expect(200)).body);
      expect(filtered.data).toHaveLength(1);
      expect(filtered.data[0]).toMatchObject({ action: 'admin.user.suspended', actor: { userId: admin.id, role: 'admin' }, targetType: 'user' });
      const seen = new Set<string>();
      let cursor: string | null = null;
      do {
        const page: AuditLogPage = AuditLogPage.parse((await get('/v1/admin/audit-logs', { action: 'admin.user.suspended', limit: '1', ...(cursor ? { cursor } : {}) }).expect(200)).body);
        for (const entry of page.data) seen.add(entry.id);
        cursor = page.page.nextCursor;
      } while (cursor);
      const { rows } = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM audit_logs WHERE action = 'admin.user.suspended'`);
      expect(seen.size).toBe(rows[0]!.n);
      const future = AuditLogPage.parse((await get('/v1/admin/audit-logs', { from: new Date(Date.now() + 60_000).toISOString() }).expect(200)).body);
      expect(future.data).toEqual([]);
    });
  });
});

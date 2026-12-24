import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { InMemoryMailTransport } from '@nestjs/mail';
import { OutboxRelay } from '@nestjs/outbox';
import { AdminDashboard, BookingView, CampaignPage, CampaignView, NotificationPage, ProblemDetails } from '@hobbi/validation';
import type { Pool } from 'pg';
import request from 'supertest';
import { PG_POOL } from '../src/database/database.module.js';
import { MailTransportHolder } from '../src/infrastructure/mail/mail.module.js';
import { AccountsService } from '../src/modules/accounts/accounts.service.js';
import { CampaignsService } from '../src/modules/campaigns/campaigns.service.js';
import { type Account, bookingFixtures, PASSWORD } from './support/booking-fixtures.js';
import { clearOutbox } from './support/test-database.js';
import { createTestApp } from './support/test-app.js';

const problem = (res: request.Response) => ProblemDetails.parse(res.body);

describe('Campaigns (M11)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<NestExpressApplication['getHttpServer']>;
  let pool: Pool;
  let mail: InMemoryMailTransport;
  const fx = bookingFixtures(() => ({ http, pool, mail }));
  const { signUp, makeClub, makeSession, addManager, book } = fx;

  const create = (who: Account, clubId: string, body: Record<string, unknown>) => request(http).post(`/v1/clubs/${clubId}/campaigns`).set(who.auth).send(body);
  const draft = async (who: Account, clubId: string, body: Record<string, unknown>) => CampaignView.parse((await create(who, clubId, body).expect(201)).body);
  const send = (who: Account, campaignId: string, body: Record<string, unknown> = {}) => request(http).post(`/v1/campaigns/${campaignId}/send`).set(who.auth).send(body);
  const relay = async (target: NestExpressApplication = app) => {
    // Fan-out runs through the outbox, one batch per message; a few rounds let chained messages run.
    for (let i = 0; i < 8; i++) await target.get(OutboxRelay).runOnce();
  };
  const recipients = async (campaignId: string) =>
    new Set((await pool.query<{ user_id: string }>('SELECT user_id FROM campaign_deliveries WHERE campaign_id = $1', [campaignId])).rows.map((r) => r.user_id));
  const statusOf = async (campaignId: string) =>
    (await pool.query<{ status: string; failure_reason: string | null; recipient_count: number }>('SELECT status, failure_reason, recipient_count FROM campaigns WHERE id = $1', [campaignId])).rows[0]!;
  const campaignNotes = async (who: Account) =>
    NotificationPage.parse((await request(http).get('/v1/notifications').query({ limit: '100' }).set(who.auth).expect(200)).body).data.filter((n) => n.type === 'campaign');
  const sendAndDeliver = async (who: Account, campaignId: string) => {
    const res = await send(who, campaignId).expect(202);
    expect(CampaignView.parse(res.body).status).toBe('sending');
    await relay();
    return recipients(campaignId);
  };
  const approved = async (owner: Account, explorer: Account, sessionId: string) => {
    const booking = BookingView.parse((await book(explorer, sessionId).expect(201)).body);
    await request(http).post(`/v1/bookings/${booking.id}/approve`).set(owner.auth).expect(200);
    return booking.id;
  };
  const moveSession = (sessionId: string, startsAgo: string) =>
    pool.query(`UPDATE activity_sessions SET starts_at = now() - $2::interval, ends_at = now() - $2::interval + interval '2 hours' WHERE id = $1`, [sessionId, startsAgo]);

  beforeAll(async () => {
    app = await createTestApp();
    http = app.getHttpServer();
    pool = app.get(PG_POOL);
    mail = app.get(MailTransportHolder).transport as InMemoryMailTransport;
    await pool.query('TRUNCATE users, clubs CASCADE');
    await clearOutbox(pool);
  });
  afterAll(async () => {
    await pool.query('TRUNCATE users, clubs CASCADE');
    await clearOutbox(pool);
    await app.close();
  });

  it('reaches exactly the right people for each audience and type (BR-CMP-2, Q-54, Q-55)', async () => {
    const owner = await signUp('club', 'Owner');
    const club = await makeClub(owner);
    const upcoming = await makeSession(owner, club, { capacity: 20 });
    const recent = await makeSession(owner, club, { capacity: 20, title: 'Recent' });
    const old = await makeSession(owner, club, { capacity: 20, title: 'Old' });
    const other = await makeSession(owner, club, { capacity: 20, title: 'Other' });
    const names = ['follower', 'muted', 'member', 'pendingMember', 'recent', 'old', 'pendingBooker', 'cancelled', 'session', 'pendingSession', 'otherSession', 'suspended', 'leaving', 'deleted', 'stranger'] as const;
    const p = Object.fromEntries(await Promise.all(names.map(async (n) => [n, await signUp('explorer', n)] as const))) as Record<(typeof names)[number], Account>;

    for (const who of [p.follower, p.muted, p.suspended, p.leaving, p.deleted]) await request(http).put(`/v1/clubs/${club.clubId}/follow`).set(who.auth).expect(200);
    await request(http).patch(`/v1/clubs/${club.clubId}/follow`).set(p.muted.auth).send({ muted: true }).expect(200);
    await request(http).post(`/v1/clubs/${club.clubId}/membership-requests`).set(p.pendingMember.auth).expect(201); // approval mode: pending
    await pool.query(`UPDATE club_settings SET membership_mode = 'open' WHERE club_id = $1`, [club.clubId]);
    await request(http).post(`/v1/clubs/${club.clubId}/membership-requests`).set(p.member.auth).expect(201);

    await approved(owner, p.recent, recent.sessionId);
    await book(p.pendingBooker, recent.sessionId).expect(201);
    const cancelledBooking = await approved(owner, p.cancelled, recent.sessionId);
    await request(http).post(`/v1/bookings/${cancelledBooking}/cancel`).set(p.cancelled.auth).send({}).expect(200);
    await approved(owner, p.old, old.sessionId);
    await approved(owner, p.session, upcoming.sessionId);
    await book(p.pendingSession, upcoming.sessionId).expect(201); // pending: never a participant
    await approved(owner, p.otherSession, other.sessionId);
    await moveSession(recent.sessionId, '30 days');
    await moveSession(old.sessionId, '13 months');

    await pool.query(`UPDATE users SET status = 'suspended' WHERE id = $1`, [p.suspended.id]);
    await request(http).post('/v1/me/deletion').set(p.leaving.auth).send({ password: PASSWORD }).expect(200);
    await pool.query(`UPDATE users SET status = 'deleted' WHERE id = $1`, [p.deleted.id]);

    const cases: [Record<string, unknown>, (keyof typeof p)[]][] = [
      [{ type: 'promotion', audience: 'followers' }, ['follower']],
      [{ type: 'announcement', audience: 'followers' }, ['follower', 'muted']],
      [{ type: 'announcement', audience: 'members' }, ['member']],
      [{ type: 'announcement', audience: 'past_participants' }, ['recent']],
      [{ type: 'announcement', audience: 'session_participants', sessionId: upcoming.sessionId }, ['session']],
      [{ type: 'activity_reminder', audience: 'session_participants', sessionId: upcoming.sessionId }, ['session']],
    ];
    for (const [shape, expected] of cases) {
      const campaign = await draft(owner, club.clubId, { title: 'Hello', body: 'News from the club', ...shape });
      const got = await sendAndDeliver(owner, campaign.id);
      expect([...got].sort(), JSON.stringify(shape)).toEqual(expected.map((k) => p[k].id).sort());
      expect(await statusOf(campaign.id)).toMatchObject({ status: 'sent', recipient_count: expected.length });
    }
    // Q-16: promotions go to followers only, so a muted follower who is also a member gets none.
    for (const audience of ['members', 'past_participants']) {
      await create(owner, club.clubId, { type: 'promotion', audience, title: 'Sale', body: 'Ten percent off' }).expect(400);
    }
    await create(owner, club.clubId, { type: 'promotion', audience: 'session_participants', sessionId: upcoming.sessionId, title: 'Sale', body: 'x' }).expect(400);
    expect(await campaignNotes(p.follower)).toHaveLength(2);
    const note = (await campaignNotes(p.session))[0]!;
    expect(note).toMatchObject({ title: 'Hello', body: 'News from the club', data: { clubId: club.clubId, sessionId: upcoming.sessionId } });
  });

  it('delivers once per person whatever is retried, and schedules, cancels and fails safely (BR-CMP-3, Q-57)', async () => {
    const owner = await signUp('club', 'Owner');
    const club = await makeClub(owner);
    const fans: Account[] = [];
    for (let i = 0; i < 3; i++) {
      const fan = await signUp('explorer', `Fan${i}`);
      await request(http).put(`/v1/clubs/${club.clubId}/follow`).set(fan.auth).expect(200);
      fans.push(fan);
    }
    const service = app.get(CampaignsService);

    // Retried fan-out and an Idempotency-Key replay deliver nothing twice.
    const now = await draft(owner, club.clubId, { type: 'promotion', audience: 'followers', title: 'Sale', body: 'Ten percent off' });
    const key = randomUUID();
    const first = await send(owner, now.id).set('Idempotency-Key', key).expect(202);
    const replay = await send(owner, now.id).set('Idempotency-Key', key).expect(202);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(replay.body).toEqual(first.body);
    await relay();
    await service.dispatch({ campaignId: now.id });
    await service.dispatch({ campaignId: now.id });
    expect((await recipients(now.id)).size).toBe(3);
    for (const fan of fans) expect(await campaignNotes(fan)).toHaveLength(1);
    expect(problem(await send(owner, now.id).expect(409)).code).toBe('CAMPAIGN_INVALID_STATE');

    // Scheduled: due campaigns start once, however often the sweep runs.
    const later = await draft(owner, club.clubId, { type: 'announcement', audience: 'followers', title: 'Closed', body: 'Closed on Monday' });
    await send(owner, later.id, { scheduledAt: new Date(Date.now() - 1000).toISOString() }).expect(422);
    const scheduled = CampaignView.parse((await send(owner, later.id, { scheduledAt: new Date(Date.now() + 3_600_000).toISOString() }).expect(202)).body);
    expect(scheduled.status).toBe('scheduled');
    expect(await service.startDue()).toBe(0);
    await pool.query(`UPDATE campaigns SET scheduled_at = now() - interval '1 second' WHERE id = $1`, [later.id]);
    await Promise.all([service.startDue(), service.startDue()]);
    await relay();
    expect(await statusOf(later.id)).toMatchObject({ status: 'sent', recipient_count: 3 });
    await request(http).post(`/v1/campaigns/${later.id}/cancel`).set(owner.auth).expect(409);

    // Cancel racing the sweep: exactly one wins.
    for (let round = 0; round < 5; round++) {
      const racer = await draft(owner, club.clubId, { type: 'announcement', audience: 'followers', title: 'Race', body: `Round ${round}` });
      await send(owner, racer.id, { scheduledAt: new Date(Date.now() + 3_600_000).toISOString() }).expect(202);
      await pool.query(`UPDATE campaigns SET scheduled_at = now() - interval '1 second' WHERE id = $1`, [racer.id]);
      const [cancel] = await Promise.all([request(http).post(`/v1/campaigns/${racer.id}/cancel`).set(owner.auth), service.startDue()]);
      await relay();
      const final = await statusOf(racer.id);
      if (cancel.status === 200) {
        expect(final.status).toBe('cancelled');
        expect((await recipients(racer.id)).size).toBe(0);
      } else {
        expect(cancel.status).toBe(409);
        expect(final.status).toBe('sent');
      }
    }

    // Conditions are checked again at delivery: a lapsed subscription or a suspended club fails the campaign.
    for (const breakIt of [
      () => pool.query(`UPDATE club_subscriptions SET status = 'past_due' WHERE club_id = $1`, [club.clubId]),
      () => pool.query(`UPDATE clubs SET status = 'suspended' WHERE id = $1`, [club.clubId]),
    ]) {
      const doomed = await draft(owner, club.clubId, { type: 'announcement', audience: 'followers', title: 'Doomed', body: 'Never sent' });
      await send(owner, doomed.id, { scheduledAt: new Date(Date.now() + 3_600_000).toISOString() }).expect(202);
      await breakIt();
      await pool.query(`UPDATE campaigns SET scheduled_at = now() - interval '1 second' WHERE id = $1`, [doomed.id]);
      await service.startDue();
      await relay();
      expect(await statusOf(doomed.id)).toMatchObject({ status: 'failed', recipient_count: 0 });
      expect((await statusOf(doomed.id)).failure_reason).toBeTruthy();
      expect((await recipients(doomed.id)).size).toBe(0);
      await pool.query(`UPDATE club_subscriptions SET status = 'active' WHERE club_id = $1`, [club.clubId]);
      await pool.query(`UPDATE clubs SET status = 'active' WHERE id = $1`, [club.clubId]);
    }

    // A reminder cannot be scheduled after its session starts, and fails if the session has started at delivery.
    const { sessionId: soon } = await makeSession(owner, club, { startsInHours: 3 });
    const fan = fans[2]!;
    const reminderBooking = BookingView.parse((await book(fan, soon).expect(201)).body);
    await request(http).post(`/v1/bookings/${reminderBooking.id}/approve`).set(owner.auth).expect(200);
    const reminder = await draft(owner, club.clubId, { type: 'activity_reminder', audience: 'session_participants', sessionId: soon, title: 'Tonight', body: 'Bring shoes' });
    expect(problem(await send(owner, reminder.id, { scheduledAt: new Date(Date.now() + 4 * 3_600_000).toISOString() }).expect(422)).code).toBe('INVALID_CAMPAIGN_TARGET');
    await send(owner, reminder.id, { scheduledAt: new Date(Date.now() + 3_600_000).toISOString() }).expect(202);
    await pool.query(`UPDATE activity_sessions SET starts_at = now() - interval '10 minutes', ends_at = now() + interval '1 hour' WHERE id = $1`, [soon]);
    await pool.query(`UPDATE campaigns SET scheduled_at = now() - interval '1 second' WHERE id = $1`, [reminder.id]);
    await service.startDue();
    await relay();
    expect(await statusOf(reminder.id)).toMatchObject({ status: 'failed', recipient_count: 0 });

    // Dismissing a campaign notification, and anonymizing a recipient, both still work.
    const note = (await campaignNotes(fans[0]!))[0]!;
    await request(http).delete(`/v1/notifications/${note.id}`).set(fans[0]!.auth).expect(204);
    await request(http).post('/v1/me/deletion').set(fans[1]!.auth).send({ password: PASSWORD }).expect(200);
    await pool.query(`UPDATE users SET deletion_requested_at = now() - interval '30 days' WHERE id = $1`, [fans[1]!.id]);
    await app.get(AccountsService).anonymizeDueAccounts();
    expect((await pool.query('SELECT count(*)::int AS n FROM campaign_deliveries WHERE user_id = $1', [fans[1]!.id])).rows[0]).toEqual({ n: 0 });
    expect((await statusOf(now.id)).recipient_count).toBe(3);
  });

  it('fans out in batches, one outbox message each, without reaching anyone twice', async () => {
    const small = await createTestApp({ CAMPAIGN_FANOUT_BATCH: '2' });
    try {
      const server = small.getHttpServer();
      const owner = await signUp('club', 'Owner');
      const club = await makeClub(owner);
      const fans: Account[] = [];
      for (let i = 0; i < 5; i++) {
        const fan = await signUp('explorer', `Batch${i}`);
        await request(http).put(`/v1/clubs/${club.clubId}/follow`).set(fan.auth).expect(200);
        fans.push(fan);
      }
      const campaign = CampaignView.parse(
        (await request(server).post(`/v1/clubs/${club.clubId}/campaigns`).set(owner.auth).send({ type: 'promotion', audience: 'followers', title: 'Batches', body: 'Five fans' }).expect(201)).body,
      );
      await request(server).post(`/v1/campaigns/${campaign.id}/send`).set(owner.auth).send({}).expect(202);
      const service = small.get(CampaignsService);
      await service.dispatch({ campaignId: campaign.id }); // a direct re-dispatch next to the queued message
      expect((await recipients(campaign.id)).size).toBe(2);
      expect((await statusOf(campaign.id)).status).toBe('sending');
      await relay(small);
      expect(await statusOf(campaign.id)).toMatchObject({ status: 'sent', recipient_count: 5 });
      for (const fan of fans) expect(await campaignNotes(fan)).toHaveLength(1);
    } finally {
      await small.close();
    }
  });

  it('enforces drafts, targets, the subscription and access (BR-CMP-1, BR-CMP-4, Q-56)', async () => {
    const owner = await signUp('club', 'Owner');
    const club = await makeClub(owner);
    const { sessionId } = await makeSession(owner, club);
    const otherOwner = await signUp('club', 'Other');
    const otherClub = await makeClub(otherOwner);
    const otherSession = await makeSession(otherOwner, otherClub);
    const [noPerm, marketer, explorer] = [await signUp('club', 'NoPerm'), await signUp('club', 'Marketer'), await signUp('explorer', 'Ex')];
    await addManager(owner, club.clubId, noPerm, ['bookings.manage']);
    await addManager(owner, club.clubId, marketer, ['campaigns.manage']);

    await create(owner, club.clubId, { type: 'activity_reminder', audience: 'followers', title: 't', body: 'b' }).expect(400);
    await create(owner, club.clubId, { type: 'promotion', audience: 'session_participants', title: 't', body: 'b' }).expect(400);
    await create(owner, club.clubId, { type: 'promotion', audience: 'followers', sessionId, title: 't', body: 'b' }).expect(400);
    await create(owner, club.clubId, { type: 'promotion', audience: 'followers', title: 'x'.repeat(81), body: 'b' }).expect(400);
    await create(owner, club.clubId, { type: 'promotion', audience: 'followers', title: 't', body: 'x'.repeat(501) }).expect(400);
    expect(problem(await create(owner, club.clubId, { type: 'announcement', audience: 'session_participants', sessionId: otherSession.sessionId, title: 't', body: 'b' }).expect(422)).code).toBe('INVALID_CAMPAIGN_TARGET');
    expect(problem(await create(owner, club.clubId, { type: 'promotion', audience: 'followers', activityId: otherSession.activityId, title: 't', body: 'b' }).expect(422)).code).toBe('INVALID_CAMPAIGN_TARGET');

    await create(noPerm, club.clubId, { type: 'promotion', audience: 'followers', title: 't', body: 'b' }).expect(403);
    await create(explorer, club.clubId, { type: 'promotion', audience: 'followers', title: 't', body: 'b' }).expect(403);
    const campaign = await draft(marketer, club.clubId, { type: 'promotion', audience: 'followers', title: 'Spring', body: 'Course starts soon' });
    await request(http).get(`/v1/campaigns/${campaign.id}`).set(noPerm.auth).expect(403);
    await request(http).get(`/v1/campaigns/${campaign.id}`).set(otherOwner.auth).expect(404);
    await request(http).get(`/v1/campaigns/${campaign.id}`).set(owner.auth).expect(200);

    const edited = CampaignView.parse((await request(http).patch(`/v1/campaigns/${campaign.id}`).set(marketer.auth).send({ body: 'Course starts Monday' }).expect(200)).body);
    expect(edited.body).toBe('Course starts Monday');
    expect(problem(await request(http).patch(`/v1/campaigns/${campaign.id}`).set(marketer.auth).send({ type: 'activity_reminder' }).expect(422)).code).toBe('INVALID_CAMPAIGN_TARGET');
    await request(http).post(`/v1/campaigns/${campaign.id}/cancel`).set(marketer.auth).expect(409);

    await pool.query(`UPDATE club_subscriptions SET status = 'canceled' WHERE club_id = $1`, [club.clubId]);
    expect(problem(await send(marketer, campaign.id).expect(422)).code).toBe('SUBSCRIPTION_REQUIRED');
    expect(problem(await create(marketer, club.clubId, { type: 'promotion', audience: 'followers', title: 't', body: 'b' }).expect(422)).code).toBe('SUBSCRIPTION_REQUIRED');
    const history = CampaignPage.parse((await request(http).get(`/v1/clubs/${club.clubId}/campaigns`).set(marketer.auth).expect(200)).body);
    expect(history.data.map((c) => c.id)).toEqual([campaign.id]); // history stays readable
    await pool.query(`UPDATE club_subscriptions SET status = 'active' WHERE club_id = $1`, [club.clubId]);
    await pool.query(`UPDATE clubs SET status = 'suspended' WHERE id = $1`, [club.clubId]);
    expect(problem(await send(marketer, campaign.id).expect(422)).code).toBe('CAMPAIGN_INVALID_STATE');
    await pool.query(`UPDATE clubs SET status = 'active' WHERE id = $1`, [club.clubId]);

    await send(marketer, campaign.id).expect(202);
    await request(http).patch(`/v1/campaigns/${campaign.id}`).set(marketer.auth).send({ body: 'late edit' }).expect(409);
    await request(http).delete(`/v1/campaigns/${campaign.id}`).set(marketer.auth).expect(409);
    const spare = await draft(marketer, club.clubId, { type: 'announcement', audience: 'members', title: 'Spare', body: 'Not needed' });
    await request(http).delete(`/v1/campaigns/${spare.id}`).set(marketer.auth).expect(204);
    await relay();

    const admin = await signUp('explorer', 'Admin');
    await pool.query(`UPDATE users SET account_type = 'admin' WHERE id = $1`, [admin.id]);
    const all = CampaignPage.parse((await request(http).get('/v1/admin/campaigns').query({ clubId: club.clubId }).set(admin.auth).expect(200)).body);
    expect(all.data.map((c) => c.id)).toEqual([campaign.id]);
    await request(http).get('/v1/admin/campaigns').set(owner.auth).expect(403);
    const dashboard = AdminDashboard.parse((await request(http).get('/v1/admin/dashboard').set(admin.auth).expect(200)).body);
    expect(dashboard.totals.campaignsSentLast30Days).toBeGreaterThanOrEqual(1);
    expect(dashboard.totals.campaignsSending).toBe(0);
  });
});

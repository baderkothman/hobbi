import type { AddressInfo } from 'node:net';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { InMemoryMailTransport } from '@nestjs/mail';
import { OutboxRelay } from '@nestjs/outbox';
import {
  ActivitySessionView,
  ActivityView,
  AdminClubView,
  BookingView,
  ClubOverview,
  ClubView,
  ConversationView,
  InitiateUploadResponse,
  LocationView,
  MediaView,
  NotificationPage,
  PostView,
  ProblemDetails,
  REALTIME_NAMESPACE,
  ReviewView,
  TicketView,
  WaitlistEntryView,
} from '@hobbi/validation';
import type { Pool } from 'pg';
import { io, type Socket } from 'socket.io-client';
import request from 'supertest';
import { PG_POOL } from '../src/database/database.module.js';
import { MailTransportHolder } from '../src/infrastructure/mail/mail.module.js';
import { type Account, bookingFixtures, inHours, SPORTS } from './support/booking-fixtures.js';
import { fixtures } from './support/media-fixtures.js';
import { clearOutbox } from './support/test-database.js';
import { createTestApp } from './support/test-app.js';

const problem = (res: request.Response) => ProblemDetails.parse(res.body);
const PDF = Buffer.from('%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');

/**
 * Phase 4 cross-module journeys, through HTTP and Socket.IO only. SQL is used solely where time has
 * to pass (a session moving into the past), and each such step says so.
 */
describe('Cross-module journeys (Phase 4)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<NestExpressApplication['getHttpServer']>;
  let pool: Pool;
  let mail: InMemoryMailTransport;
  let base: string;
  let admin: Account;
  const sockets: Socket[] = [];
  const fx = bookingFixtures(() => ({ http, pool, mail }));
  const { signUp, makeClub, makeSession, book, reconcile } = fx;

  const upload = async (who: Account, body: Record<string, unknown>, bytes: Buffer) => {
    const started = InitiateUploadResponse.parse((await request(http).post('/v1/media/uploads').set(who.auth).send({ ...body, sizeBytes: bytes.length }).expect(201)).body);
    const put = await fetch(started.upload.url, { method: 'PUT', headers: started.upload.headers, body: new Uint8Array(bytes) });
    expect(put.status).toBe(200);
    return MediaView.parse((await request(http).post(`/v1/media/${started.media.id}/complete`).set(who.auth).expect(200)).body);
  };
  const notifications = async (who: Account) =>
    NotificationPage.parse((await request(http).get('/v1/notifications').query({ limit: '100' }).set(who.auth).expect(200)).body).data;
  const caseFor = async (mediaId: string, kind = 'initial') =>
    (await pool.query<{ id: string }>('SELECT id FROM moderation_cases WHERE media_id = $1 AND kind = $2', [mediaId, kind])).rows[0]!.id;
  const connect = (who: Account) =>
    new Promise<Socket>((resolve, reject) => {
      const socket = io(`${base}${REALTIME_NAMESPACE}`, { transports: ['websocket'], auth: { token: who.auth.Authorization!.slice(7) }, reconnection: false, forceNew: true });
      sockets.push(socket);
      socket.once('connect', () => resolve(socket));
      socket.once('connect_error', reject);
    });
  const next = <T>(socket: Socket, event: string, match: (data: T) => boolean = () => true, ms = 4000) =>
    new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`no ${event}`)), ms);
      const listener = (envelope: { data: T }) => {
        if (!match(envelope.data)) return;
        clearTimeout(timer);
        socket.off(event, listener);
        resolve(envelope.data);
      };
      socket.on(event, listener);
    });

  beforeAll(async () => {
    app = await createTestApp();
    await app.listen(0, '127.0.0.1');
    http = app.getHttpServer();
    base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    pool = app.get(PG_POOL);
    mail = app.get(MailTransportHolder).transport as InMemoryMailTransport;
    await pool.query('TRUNCATE users, clubs, audit_logs CASCADE');
    await clearOutbox(pool);
    admin = await signUp('explorer', 'Admin');
    await pool.query(`UPDATE users SET account_type = 'admin' WHERE id = $1`, [admin.id]); // the CLI bootstrap (Q-15), done directly
  });
  afterEach(() => {
    for (const socket of sockets.splice(0)) socket.close();
  });
  afterAll(async () => {
    await pool.query('TRUNCATE users, clubs, audit_logs CASCADE');
    await clearOutbox(pool);
    await app.close();
  });

  it('a club goes from sign-up to a reviewed session: verification, subscription, publishing, booking, check-in, review', async () => {
    const owner = await signUp('club', 'Founder');
    const club = ClubView.parse((await request(http).post('/v1/clubs').set(owner.auth).send({ name: 'Journey Climbing' }).expect(201)).body);
    const location = LocationView.parse(
      (
        await request(http)
          .post(`/v1/clubs/${club.id}/locations`)
          .set(owner.auth)
          .send({ name: 'Main wall', addressLine1: 'Fő utca 2', city: 'Budapest', countryCode: 'HU', location: { lat: 47.5, lng: 19.04 } })
          .expect(201)
      ).body,
    );
    const activity = ActivityView.parse(
      (
        await request(http)
          .post(`/v1/clubs/${club.id}/activities`)
          .set(owner.auth)
          .send({ title: 'Evening bouldering', categoryId: SPORTS, locationId: location.id, price: { amountMinor: 3000, currency: 'HUF' }, defaultCapacity: 6 })
          .expect(201)
      ).body,
    );
    // Starts in 30 minutes, so the check-in window (from 1 hour before) is open.
    const session = ActivitySessionView.parse(
      (await request(http).post(`/v1/activities/${activity.id}/sessions`).set(owner.auth).send({ startsAt: inHours(0.5), endsAt: inHours(2.5), timezone: 'Europe/Budapest' }).expect(201)).body,
    );
    expect(problem(await request(http).post(`/v1/activities/${activity.id}/publish`).set(owner.auth).expect(422)).code).toBe('CLUB_NOT_VERIFIED');

    // Verification: rejected once, then approved.
    const doc = await upload(owner, { purpose: 'verification_document', contentType: 'application/pdf', clubId: club.id }, PDF);
    const first = (await request(http).post(`/v1/clubs/${club.id}/verification-requests`).set(owner.auth).send({ documents: [{ mediaId: doc.id, type: 'business_registration' }] }).expect(201)).body as { current: { id: string } };
    await request(http).post(`/v1/admin/verification-requests/${first.current.id}/reject`).set(admin.auth).send({ reason: 'The extract is older than 3 months.' }).expect(200);
    expect((await notifications(owner)).some((n) => n.type === 'verification.decided')).toBe(true);
    const doc2 = await upload(owner, { purpose: 'verification_document', contentType: 'application/pdf', clubId: club.id }, PDF);
    const second = (await request(http).post(`/v1/clubs/${club.id}/verification-requests`).set(owner.auth).send({ documents: [{ mediaId: doc2.id, type: 'business_registration' }] }).expect(201)).body as { current: { id: string } };
    await request(http).post(`/v1/admin/verification-requests/${second.current.id}/approve`).set(admin.auth).expect(200);

    // Subscription: Q-07 lets only admins set it until a billing provider exists.
    expect(problem(await request(http).post(`/v1/activities/${activity.id}/publish`).set(owner.auth).expect(422)).code).toBe('SUBSCRIPTION_REQUIRED');
    await request(http).put(`/v1/admin/clubs/${club.id}/subscription`).set(admin.auth).send({ status: 'active', currentPeriodEnd: inHours(24 * 30), note: 'Paid by bank transfer (no billing provider yet, Q-07).' }).expect(200);
    await request(http).post(`/v1/activities/${activity.id}/publish`).set(owner.auth).expect(200);

    // An explorer finds it, books, is approved, and checks in with the ticket.
    const explorer = await signUp('explorer', 'Climber');
    await request(http).get(`/v1/activities/${activity.id}`).expect(200);
    const booking = BookingView.parse((await book(explorer, session.id).expect(201)).body);
    expect((await notifications(owner)).some((n) => n.type === 'booking.requested')).toBe(true);
    await request(http).post(`/v1/bookings/${booking.id}/approve`).set(owner.auth).expect(200);
    const ticket = TicketView.parse((await request(http).get(`/v1/bookings/${booking.id}/ticket`).set(explorer.auth).expect(200)).body);
    await request(http).post(`/v1/sessions/${session.id}/check-ins`).set(owner.auth).send({ ticketCode: ticket.ticketCode }).expect(200);

    // Time passes: the session ends (SQL, the only way to move time).
    await pool.query(`UPDATE activity_sessions SET starts_at = now() - interval '3 hours', ends_at = now() - interval '1 hour' WHERE id = $1`, [session.id]);
    const review = ReviewView.parse((await request(http).post(`/v1/bookings/${booking.id}/review`).set(explorer.auth).send({ rating: 5, body: 'Great routes.' }).expect(201)).body);
    await request(http).put(`/v1/reviews/${review.id}/reply`).set(owner.auth).send({ body: 'Thanks, come again!' }).expect(200);
    expect((await notifications(explorer)).some((n) => n.type === 'review.replied')).toBe(true);

    const overview = ClubOverview.parse((await request(http).get(`/v1/clubs/${club.id}/analytics/overview`).query({ from: inHours(-24).slice(0, 10), to: inHours(0).slice(0, 10) }).set(owner.auth).expect(200)).body);
    expect(overview).toMatchObject({ bookings: { requested: 1, approved: 1 }, attendance: { present: 1 }, reviews: { count: 1, average: 5 } });
    const adminView = AdminClubView.parse((await request(http).get(`/v1/admin/clubs/${club.id}`).set(admin.auth).expect(200)).body);
    expect(adminView).toMatchObject({ verificationStatus: 'verified', subscriptionStatus: 'active', owner: { id: owner.id }, publishedActivityCount: 1 });
  });

  it('a waitlist under contention: freed seats go to the next in line, and nobody overbooks', async () => {
    const owner = await signUp('club', 'Owner');
    const club = await makeClub(owner);
    const { sessionId } = await makeSession(owner, club, { capacity: 1 });
    const [first, second, third, latecomer] = await Promise.all(['First', 'Second', 'Third', 'Late'].map((n) => signUp('explorer', n)));
    const held = BookingView.parse((await book(first, sessionId).expect(201)).body);
    await request(http).post(`/v1/bookings/${held.id}/approve`).set(owner.auth).expect(200);
    const join = async (who: Account) => WaitlistEntryView.parse((await request(http).post(`/v1/sessions/${sessionId}/waitlist-entries`).set(who.auth).send({}).expect(201)).body);
    const secondEntry = await join(second);
    const thirdEntry = await join(third);
    expect(thirdEntry.position).toBe(2);

    await request(http).post(`/v1/bookings/${held.id}/cancel`).set(first.auth).send({}).expect(200);
    const offered = WaitlistEntryView.parse((await request(http).get('/v1/me/waitlist-entries').set(second.auth).expect(200)).body.data[0]);
    expect(offered).toMatchObject({ id: secondEntry.id, status: 'offered' });
    expect((await notifications(second)).some((n) => n.type === 'waitlist.offered')).toBe(true);
    expect(problem(await book(latecomer, sessionId).expect(409)).code).toBe('SESSION_FULL'); // the offer holds the seat

    await request(http).post(`/v1/waitlist-entries/${secondEntry.id}/decline`).set(second.auth).expect(200);
    // The seat moves on: the third person's accept races a direct booking; exactly one gets it.
    const [accepted, direct] = await Promise.all([
      request(http).post(`/v1/waitlist-entries/${thirdEntry.id}/accept`).set(third.auth).send({}),
      book(latecomer, sessionId),
    ]);
    expect([accepted.status, direct.status].filter((s) => s === 201 || s === 200)).toHaveLength(1);
    expect(await reconcile()).toEqual([]);
  });

  it('messages and notifications travel end to end over Socket.IO', async () => {
    const owner = await signUp('club', 'Owner');
    const club = await makeClub(owner);
    const { sessionId } = await makeSession(owner, club);
    const explorer = await signUp('explorer', 'Socket fan');
    const [explorerSocket, ownerSocket] = await Promise.all([connect(explorer), connect(owner)]);

    const booking = BookingView.parse((await book(explorer, sessionId).expect(201)).body);
    const approvedNote = next<{ notification: { type: string } }>(explorerSocket, 'notification.created', (d) => d.notification.type === 'booking.approved');
    await request(http).post(`/v1/bookings/${booking.id}/approve`).set(owner.auth).expect(200);
    await app.get(OutboxRelay).runOnce();
    await approvedNote;

    const conversation = ConversationView.parse((await request(http).post('/v1/conversations').set(explorer.auth).send({ clubId: club.clubId }).expect(200)).body);
    const toClub = next<{ message: { body: string } }>(ownerSocket, 'message.created', (d) => d.message.body === 'Is there parking?');
    await request(http).post(`/v1/conversations/${conversation.id}/messages`).set(explorer.auth).send({ clientMessageId: 'q-1', body: 'Is there parking?' }).expect(201);
    await toClub;
    const toExplorer = next<{ message: { body: string; sender: { type: string } } }>(explorerSocket, 'message.created', (d) => d.message.body === 'Yes, behind the gym.');
    await request(http).post(`/v1/conversations/${conversation.id}/messages`).set(owner.auth).send({ clientMessageId: 'a-1', body: 'Yes, behind the gym.' }).expect(201);
    expect((await toExplorer).message.sender.type).toBe('club');
    const readByExplorer = next<{ reader: { userId?: string } }>(ownerSocket, 'conversation.read');
    await request(http).post(`/v1/conversations/${conversation.id}/read`).set(explorer.auth).send({}).expect(200);
    expect((await readByExplorer).reader).toEqual({ userId: explorer.id });
  });

  it('moderation: an upload is rejected, appealed, then approved and becomes visible', async () => {
    const [author, viewer] = [await signUp('explorer', 'Photographer'), await signUp('explorer', 'Viewer')];
    const avatar = await upload(author, { purpose: 'avatar', contentType: 'image/png' }, fixtures.png(64, 64));
    expect(avatar.status).toBe('pending_moderation');
    await request(http).get(`/v1/media/${avatar.id}`).set(viewer.auth).expect(404);
    await request(http).post(`/v1/admin/moderation-cases/${await caseFor(avatar.id)}/reject`).set(admin.auth).send({ reason: 'Looks like a logo.' }).expect(200);
    expect((await notifications(author)).some((n) => n.type === 'moderation.decided')).toBe(true);
    await request(http).post(`/v1/media/${avatar.id}/appeals`).set(author.auth).send({ statement: 'It is my own climbing photo.' }).expect(201);
    await request(http).post(`/v1/admin/moderation-cases/${await caseFor(avatar.id, 'appeal')}/approve`).set(admin.auth).expect(200);
    await request(http).patch('/v1/me').set(author.auth).send({ avatarMediaId: avatar.id }).expect(200);
    await request(http).get(`/v1/media/${avatar.id}`).set(viewer.auth).expect(200);
  });

  it('a club runs its community and campaigns: pins and unpins, schedules and cancels', async () => {
    const owner = await signUp('club', 'Owner');
    const club = await makeClub(owner);
    const post = PostView.parse((await request(http).post('/v1/posts').set(owner.auth).send({ body: 'Welcome!', visibility: 'public', actingClubId: club.clubId }).expect(201)).body);
    expect(PostView.parse((await request(http).post(`/v1/posts/${post.id}/pin`).set(owner.auth).expect(200)).body).pinned).toBe(true);
    expect(PostView.parse((await request(http).post(`/v1/posts/${post.id}/unpin`).set(owner.auth).expect(200)).body).pinned).toBe(false);
    const campaign = (await request(http).post(`/v1/clubs/${club.clubId}/campaigns`).set(owner.auth).send({ type: 'announcement', audience: 'followers', title: 'Holiday hours', body: 'Closed on Monday.' }).expect(201)).body as { id: string };
    await request(http).post(`/v1/campaigns/${campaign.id}/send`).set(owner.auth).send({ scheduledAt: inHours(24) }).expect(202);
    const cancelled = await request(http).post(`/v1/campaigns/${campaign.id}/cancel`).set(owner.auth).expect(200);
    expect(cancelled.body.status).toBe('cancelled');
  });
});

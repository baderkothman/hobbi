import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { InMemoryMailTransport } from '@nestjs/mail';
import {
  AttendanceView,
  BookingPage,
  BookingView,
  ClubSessionPage,
  CheckInResult,
  ParticipantPage,
  ParticipationList,
  ProblemDetails,
  RecommendationList,
  TicketView,
  WaitlistEntryPage,
  WaitlistEntryView,
} from '@hobbi/validation';
import type { Pool } from 'pg';
import request from 'supertest';
import { PG_POOL } from '../src/database/database.module.js';
import { MailTransportHolder } from '../src/infrastructure/mail/mail.module.js';
import { AccountsService } from '../src/modules/accounts/accounts.service.js';
import { BookingsSweeper } from '../src/modules/bookings/bookings.sweeper.js';
import { type Account, type Auth, bookingFixtures, DAY, HOUR, inHours, PASSWORD } from './support/booking-fixtures.js';
import { createTestApp } from './support/test-app.js';

const problem = (res: request.Response) => ProblemDetails.parse(res.body);
const MUSIC = '6f1c2b0a-3d4e-4f5a-8b6c-7d8e9f0a1b05';

describe('Bookings, waitlists and attendance (M5)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<NestExpressApplication['getHttpServer']>;
  let pool: Pool;
  let mail: InMemoryMailTransport;
  const fx = bookingFixtures(() => ({ http, pool, mail }));
  const { signUp, makeClub, makeSession, addManager, book, reconcile, seats } = fx;

  const approve = (auth: Auth, id: string) => request(http).post(`/v1/bookings/${id}/approve`).set(auth);
  const cancel = (auth: Auth, id: string, reason?: string) => request(http).post(`/v1/bookings/${id}/cancel`).set(auth).send(reason ? { reason } : {});
  const join = (auth: Auth, sessionId: string) => request(http).post(`/v1/sessions/${sessionId}/waitlist-entries`).set(auth);
  const entry = (auth: Auth, id: string, action: 'accept' | 'decline' | 'offer') => request(http).post(`/v1/waitlist-entries/${id}/${action}`).set(auth);

  beforeAll(async () => {
    app = await createTestApp();
    http = app.getHttpServer();
    pool = app.get(PG_POOL);
    mail = app.get(MailTransportHolder).transport as InMemoryMailTransport;
    await pool.query('TRUNCATE users, clubs CASCADE');
  });
  afterEach(async () => {
    expect(await reconcile()).toEqual([]);
  });
  afterAll(async () => {
    await pool.query('TRUNCATE users, clubs CASCADE');
    await app.close();
  });

  // ------------------------------------------------------------------ the sweep

  describe('authorization sweep', () => {
    const roles = ['anonymous', 'explorer', 'otherExplorer', 'otherOwner', 'managerNoPerm', 'manager', 'owner'] as const;
    type Role = (typeof roles)[number];
    let who: Record<Role, Auth>;
    let owner: Account;
    let explorer: Account;
    let club: { clubId: string; locationId: string };

    beforeAll(async () => {
      owner = await signUp('club');
      explorer = await signUp();
      const otherOwner = await signUp('club');
      const noPerm = await signUp('club');
      const manager = await signUp('club');
      club = await makeClub(owner);
      await makeClub(otherOwner);
      await addManager(owner, club.clubId, noPerm, ['club.profile', 'activities.manage']);
      await addManager(owner, club.clubId, manager, ['bookings.manage']);
      who = {
        anonymous: {},
        explorer: explorer.auth,
        otherExplorer: (await signUp()).auth,
        otherOwner: otherOwner.auth,
        managerNoPerm: noPerm.auth,
        manager: manager.auth,
        owner: owner.auth,
      };
    });

    /** A fresh booking of `explorer`, optionally approved, on a session starting in 30 minutes (attendance window open). */
    const freshBooking = async (approved = false) => {
      const { sessionId } = await makeSession(owner, club, { startsInHours: 0.5 });
      const created = BookingView.parse((await book(explorer, sessionId).expect(201)).body);
      if (approved) await approve(owner.auth, created.id).expect(200);
      return { sessionId, bookingId: created.id };
    };

    // Who may act: `manage` = staff with bookings.manage; `owner` = the explorer who booked; `both`.
    type Who = 'manage' | 'owner' | 'both';
    const expected = (role: Role, allowed: Who, ok: number): number => {
      if (role === 'anonymous') return 401;
      const isManager = role === 'manager' || role === 'owner';
      if (role === 'explorer') return allowed === 'manage' ? 403 : ok;
      if (isManager) return allowed === 'owner' ? 403 : ok;
      if (role === 'managerNoPerm') return 403;
      return 404; // another explorer, another club's owner
    };
    const bookingRoutes: Array<{ name: string; allowed: Who; ok: number; call: (a: Auth) => Promise<request.Response> }> = [
      { name: 'GET booking', allowed: 'both', ok: 200, call: async (a) => request(http).get(`/v1/bookings/${(await freshBooking()).bookingId}`).set(a) },
      { name: 'POST approve', allowed: 'manage', ok: 200, call: async (a) => approve(a, (await freshBooking()).bookingId) },
      { name: 'POST reject', allowed: 'manage', ok: 200, call: async (a) => request(http).post(`/v1/bookings/${(await freshBooking()).bookingId}/reject`).set(a).send({}) },
      { name: 'POST cancel', allowed: 'both', ok: 200, call: async (a) => cancel(a, (await freshBooking()).bookingId, 'Instructor ill') },
      { name: 'GET ticket', allowed: 'owner', ok: 200, call: async (a) => request(http).get(`/v1/bookings/${(await freshBooking(true)).bookingId}/ticket`).set(a) },
      { name: 'GET calendar.ics', allowed: 'owner', ok: 200, call: async (a) => request(http).get(`/v1/bookings/${(await freshBooking(true)).bookingId}/calendar.ics`).set(a) },
      {
        name: 'PUT attendance',
        allowed: 'manage',
        ok: 200,
        call: async (a) => request(http).put(`/v1/bookings/${(await freshBooking(true)).bookingId}/attendance`).set(a).send({ status: 'present' }),
      },
    ];
    for (const route of bookingRoutes) {
      it(route.name, async () => {
        const actual: Record<string, number> = {};
        for (const role of roles) actual[role] = (await route.call(who[role])).status;
        expect(actual).toEqual(Object.fromEntries(roles.map((r) => [r, expected(r, route.allowed, route.ok)])));
      });
    }

    it('session- and club-scoped staff routes', async () => {
      const { sessionId, bookingId } = await freshBooking(true);
      const ticket = TicketView.parse((await request(http).get(`/v1/bookings/${bookingId}/ticket`).set(explorer.auth).expect(200)).body);
      const routes = [
        (a: Auth) => request(http).get(`/v1/sessions/${sessionId}/participants`).set(a),
        (a: Auth) => request(http).get(`/v1/sessions/${sessionId}/waitlist-entries`).set(a),
        (a: Auth) => request(http).post(`/v1/sessions/${sessionId}/check-ins`).set(a).send({ ticketCode: ticket.ticketCode }),
        (a: Auth) => request(http).get(`/v1/clubs/${club.clubId}/bookings`).set(a),
      ];
      for (const call of routes) {
        const actual: Record<string, number> = {};
        for (const role of roles) actual[role] = (await call(who[role])).status;
        expect(actual).toEqual({ anonymous: 401, explorer: 403, otherExplorer: 403, otherOwner: 403, managerNoPerm: 403, manager: 200, owner: 200 });
      }
    });

    it('only explorers book, join waitlists and list their own', async () => {
      const { sessionId } = await makeSession(owner, club);
      for (const role of ['otherOwner', 'manager', 'owner'] as const) {
        expect((await request(http).post(`/v1/sessions/${sessionId}/bookings`).set(who[role]).send({})).status).toBe(403);
        expect((await join(who[role], sessionId)).status).toBe(403);
        expect((await request(http).get('/v1/me/bookings').set(who[role])).status).toBe(403);
      }
      await request(http).post(`/v1/sessions/${sessionId}/bookings`).send({}).expect(401);
      await request(http).get(`/v1/bookings/${randomUUID()}`).set(explorer.auth).expect(404);
      await request(http).post(`/v1/sessions/${randomUUID()}/bookings`).set(explorer.auth).send({}).expect(404);
    });
  });

  // ---------------------------------------------------------------- lifecycle

  describe('booking lifecycle (BR-BKG-1..11)', () => {
    let owner: Account;
    let club: { clubId: string; locationId: string };

    beforeAll(async () => {
      owner = await signUp('club');
      club = await makeClub(owner);
    });

    it('pending holds a seat; approval issues a ticket; every change is in the history', async () => {
      const explorer = await signUp('explorer', 'Bea');
      await request(http).patch('/v1/me').set(explorer.auth).send({ phone: '+36301234567' }).expect(200);
      const { sessionId, activityId } = await makeSession(owner, club, { capacity: 2 });

      const created = BookingView.parse((await book(explorer, sessionId, { note: 'First time!' }).expect(201)).body);
      expect(created).toMatchObject({ status: 'pending', note: 'First time!', ticketAvailable: false, explorer: null, activity: { id: activityId } });
      expect((await seats(sessionId)).reserved_count).toBe(1);
      expect(problem(await book(explorer, sessionId).expect(409)).code).toBe('BOOKING_EXISTS');

      // Staff see the explorer, but no phone until approval.
      const pendingView = BookingView.parse((await request(http).get(`/v1/bookings/${created.id}`).set(owner.auth).expect(200)).body);
      expect(pendingView.explorer).toEqual({ userId: explorer.id, displayName: 'Bea', phone: null });
      expect(problem(await request(http).get(`/v1/bookings/${created.id}/ticket`).set(explorer.auth).expect(409)).code).toBe('BOOKING_INVALID_STATE');
      await request(http).get(`/v1/bookings/${created.id}/calendar.ics`).set(explorer.auth).expect(409);

      const approved = BookingView.parse((await approve(owner.auth, created.id).expect(200)).body);
      expect(approved).toMatchObject({ status: 'approved', ticketAvailable: true, explorer: { phone: '+36301234567' } });
      expect(approved.decidedAt).not.toBeNull();
      expect(problem(await approve(owner.auth, created.id).expect(409)).code).toBe('BOOKING_INVALID_STATE');
      expect(problem(await request(http).post(`/v1/bookings/${created.id}/reject`).set(owner.auth).send({}).expect(409)).code).toBe('BOOKING_INVALID_STATE');
      expect((await seats(sessionId)).reserved_count).toBe(1);

      const ticket = TicketView.parse((await request(http).get(`/v1/bookings/${created.id}/ticket`).set(explorer.auth).expect(200)).body);
      // 8 characters without look-alikes (FD-17).
      expect(ticket.ticketCode).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);
      expect(ticket.holderName).toBe('Bea');

      // The explorer's view never carries the explorer block (or phones).
      const mine = BookingView.parse((await request(http).get(`/v1/bookings/${created.id}`).set(explorer.auth).expect(200)).body);
      expect(mine.explorer).toBeNull();

      // Phones disappear after the disclosure window (7 days after the end).
      await pool.query(`UPDATE activity_sessions SET starts_at = now() - interval '9 days', ends_at = now() - interval '8 days' WHERE id = $1`, [sessionId]);
      expect(BookingView.parse((await request(http).get(`/v1/bookings/${created.id}`).set(owner.auth).expect(200)).body).explorer!.phone).toBeNull();
      expect(problem(await cancel(explorer.auth, created.id).expect(409)).code).toBe('BOOKING_INVALID_STATE'); // started

      const { rows } = await pool.query<{ from_status: string | null; to_status: string; actor: string; actor_user_id: string | null }>(
        'SELECT from_status, to_status, actor, actor_user_id FROM booking_events WHERE booking_id = $1 ORDER BY created_at',
        [created.id],
      );
      expect(rows).toEqual([
        { from_status: null, to_status: 'pending', actor: 'explorer', actor_user_id: explorer.id },
        { from_status: 'pending', to_status: 'approved', actor: 'club', actor_user_id: owner.id },
      ]);
    });

    it('cancelling and rejecting release the seat; staff must give a reason; rebooking works', async () => {
      const a = await signUp();
      const b = await signUp();
      const { sessionId } = await makeSession(owner, club, { capacity: 1 });
      const first = BookingView.parse((await book(a, sessionId).expect(201)).body);
      expect(problem(await book(b, sessionId).expect(409)).code).toBe('SESSION_FULL');

      expect(problem(await cancel(owner.auth, first.id).expect(400)).errors?.[0]?.path).toBe('body.reason');
      const byClub = BookingView.parse((await cancel(owner.auth, first.id, 'Wall maintenance').expect(200)).body);
      expect(byClub).toMatchObject({ status: 'cancelled', cancelledBy: 'club', reason: 'Wall maintenance' });
      expect(problem(await cancel(a.auth, first.id).expect(409)).code).toBe('BOOKING_INVALID_STATE');
      expect((await seats(sessionId)).reserved_count).toBe(0);

      const second = BookingView.parse((await book(b, sessionId).expect(201)).body);
      await request(http).post(`/v1/bookings/${second.id}/reject`).set(owner.auth).send({ reason: 'Members only' }).expect(200);
      const again = BookingView.parse((await book(a, sessionId).expect(201)).body); // a can book again after a cancellation
      expect(BookingView.parse((await cancel(a.auth, again.id).expect(200)).body).cancelledBy).toBe('explorer');
    });

    it('refuses sessions that are not bookable, and hides non-public ones', async () => {
      const explorer = await signUp();
      const started = await makeSession(owner, club);
      await pool.query(`UPDATE activity_sessions SET starts_at = now() - interval '1 minute' WHERE id = $1`, [started.sessionId]);
      expect(problem(await book(explorer, started.sessionId).expect(422)).code).toBe('SESSION_NOT_BOOKABLE');

      const cancelled = await makeSession(owner, club);
      await request(http).post(`/v1/sessions/${cancelled.sessionId}/cancel`).set(owner.auth).send({ reason: 'Closed today' }).expect(200);
      expect(problem(await book(explorer, cancelled.sessionId).expect(422)).code).toBe('SESSION_NOT_BOOKABLE');

      const unpublished = await makeSession(owner, club);
      await request(http).post(`/v1/activities/${unpublished.activityId}/unpublish`).set(owner.auth).expect(200);
      await book(explorer, unpublished.sessionId).expect(404);

      const unverifiedOwner = await signUp('club');
      const other = await makeClub(unverifiedOwner);
      const later = await makeSession(unverifiedOwner, other);
      await pool.query(`UPDATE clubs SET verification_status = 'unverified' WHERE id = $1`, [other.clubId]);
      expect(problem(await book(explorer, later.sessionId).expect(422)).code).toBe('SESSION_NOT_BOOKABLE');
      await book(explorer, randomUUID()).expect(404);
      await book(explorer, later.sessionId, { note: 'x'.repeat(501) }).expect(400);
    });

    it('lists: the explorer’s own (upcoming, past) and the club queue with filters', async () => {
      const explorer = await signUp();
      const soon = await makeSession(owner, club, { startsInHours: 5 });
      const later = await makeSession(owner, club, { startsInHours: 50 });
      const past = await makeSession(owner, club, { startsInHours: 3 });
      const b1 = BookingView.parse((await book(explorer, later.sessionId).expect(201)).body);
      const b2 = BookingView.parse((await book(explorer, soon.sessionId).expect(201)).body);
      const b3 = BookingView.parse((await book(explorer, past.sessionId).expect(201)).body);
      await pool.query(`UPDATE activity_sessions SET starts_at = now() - interval '3 hours', ends_at = now() - interval '1 hour' WHERE id = $1`, [past.sessionId]);

      const list = async (query: Record<string, string>) =>
        BookingPage.parse((await request(http).get('/v1/me/bookings').query(query).set(explorer.auth).expect(200)).body).data.map((b) => b.id);
      expect(await list({})).toEqual([b3.id, b2.id, b1.id]);
      expect(await list({ when: 'upcoming' })).toEqual([b2.id, b1.id]);
      expect(await list({ when: 'past' })).toEqual([b3.id]);
      expect(await list({ when: 'upcoming', limit: '1' })).toEqual([b2.id]);

      const queue = BookingPage.parse((await request(http).get(`/v1/clubs/${club.clubId}/bookings`).query({ sessionId: soon.sessionId }).set(owner.auth).expect(200)).body);
      expect(queue.data.map((b) => b.id)).toEqual([b2.id]);
      expect(queue.data[0]!.explorer?.userId).toBe(explorer.id);
      const pages: string[] = [];
      let cursor: string | null = null;
      do {
        const page: BookingPage = BookingPage.parse(
          (await request(http).get(`/v1/clubs/${club.clubId}/bookings`).query({ limit: '2', status: 'pending', ...(cursor ? { cursor } : {}) }).set(owner.auth).expect(200)).body,
        );
        pages.push(...page.data.map((b) => b.id));
        cursor = page.page.nextCursor;
      } while (cursor);
      expect(new Set(pages).size).toBe(pages.length);
      expect(pages).toEqual(expect.arrayContaining([b1.id, b2.id, b3.id]));
      // Sweep-free: the past one is still pending until the sweep expires it.
      await app.get(BookingsSweeper).run();
      expect(BookingView.parse((await request(http).get(`/v1/bookings/${b3.id}`).set(explorer.auth).expect(200)).body).status).toBe('expired');
    });

    it('calendar files are UTC, escaped, folded, and carry no contact details', async () => {
      const explorer = await signUp();
      await request(http).patch('/v1/me').set(explorer.auth).send({ phone: '+36309998877' }).expect(200);
      const { sessionId } = await makeSession(owner, club, { title: 'Climb, boulder; repeat\nBEGIN:VEVENT' });
      const b = BookingView.parse((await book(explorer, sessionId).expect(201)).body);
      await approve(owner.auth, b.id).expect(200);
      const res = await request(http).get(`/v1/bookings/${b.id}/calendar.ics`).set(explorer.auth).buffer(true).parse((r, cb) => {
        let data = '';
        r.on('data', (chunk: Buffer) => (data += chunk.toString('utf8')));
        r.on('end', () => cb(null, data));
      }).expect(200);
      expect(res.headers['content-type']).toMatch(/^text\/calendar/);
      const ics = res.body as string;
      expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
      expect(ics.split('\r\n').filter((l) => l === 'BEGIN:VEVENT')).toHaveLength(1);
      expect(ics).toContain('SUMMARY:Climb\\, boulder\\; repeat\\nBEGIN:VEVENT');
      expect(ics).toMatch(/DTSTART:\d{8}T\d{6}Z\r\n/);
      expect(ics).toContain(`UID:booking-${b.id}@hobbi`);
      expect(ics).not.toContain('+36309998877');
      expect(ics).not.toContain(explorer.email);
      expect(ics).not.toMatch(/@example\.com/);
      for (const line of ics.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
    });
  });

  // ---------------------------------------------------------------- waitlists

  describe('waitlists (BR-WL-1..7)', () => {
    let owner: Account;
    let club: { clubId: string; locationId: string };

    beforeAll(async () => {
      owner = await signUp('club');
      club = await makeClub(owner);
    });

    it('FIFO offers on release, accept → pending booking, reject → next, decline → pool', async () => {
      const [a, b, c, d] = [await signUp(), await signUp(), await signUp(), await signUp()];
      const { sessionId } = await makeSession(owner, club, { capacity: 1 });
      const first = BookingView.parse((await book(a, sessionId).expect(201)).body);
      expect(problem(await join(a.auth, sessionId).expect(409)).code).toBe('BOOKING_EXISTS');
      const eb = WaitlistEntryView.parse((await join(b.auth, sessionId).expect(201)).body);
      const ec = WaitlistEntryView.parse((await join(c.auth, sessionId).expect(201)).body);
      expect([eb.position, ec.position]).toEqual([1, 2]);
      expect(problem(await join(b.auth, sessionId).expect(409)).code).toBe('WAITLIST_ENTRY_EXISTS');

      await cancel(a.auth, first.id).expect(200);
      const offered = WaitlistEntryPage.parse((await request(http).get('/v1/me/waitlist-entries').query({ sessionId }).set(b.auth).expect(200)).body).data[0]!;
      expect(offered).toMatchObject({ id: eb.id, status: 'offered', position: null });
      const deadline = Date.parse(offered.offerExpiresAt!);
      expect(deadline).toBeLessThanOrEqual(Date.now() + 12 * HOUR + 60_000);
      expect((await seats(sessionId)).reserved_count).toBe(1);
      const cNow = WaitlistEntryPage.parse((await request(http).get('/v1/me/waitlist-entries').set(c.auth).expect(200)).body).data[0]!;
      expect(cNow.position).toBe(1);

      expect(problem(await book(b, sessionId).expect(409)).code).toBe('WAITLIST_OFFER_PENDING');
      expect((await entry(c.auth, eb.id, 'accept')).status).toBe(404); // not c's entry
      const accepted = BookingView.parse((await entry(b.auth, eb.id, 'accept').expect(200)).body);
      expect(accepted.status).toBe('pending');
      expect(problem(await entry(b.auth, eb.id, 'accept').expect(409)).code).toBe('WAITLIST_INVALID_STATE');

      await request(http).post(`/v1/bookings/${accepted.id}/reject`).set(owner.auth).send({}).expect(200);
      const cOffer = WaitlistEntryView.parse((await entry(c.auth, ec.id, 'decline').expect(200)).body);
      expect(cOffer.status).toBe('declined');
      expect((await seats(sessionId)).reserved_count).toBe(0); // nobody else waits: back to the pool
      expect(problem(await join(d.auth, sessionId).expect(409)).code).toBe('SESSION_NOT_FULL');
      await book(d, sessionId).expect(201);

      // Staff see the queue; leaving and removing.
      const e = await signUp();
      const ee = WaitlistEntryView.parse((await join(e.auth, sessionId).expect(201)).body);
      const f = await signUp();
      const ef = WaitlistEntryView.parse((await join(f.auth, sessionId).expect(201)).body);
      const queue = WaitlistEntryPage.parse((await request(http).get(`/v1/sessions/${sessionId}/waitlist-entries`).set(owner.auth).expect(200)).body);
      expect(queue.data.map((x) => [x.id, x.position, x.user?.userId])).toEqual([
        [ee.id, 1, e.id],
        [ef.id, 2, f.id],
      ]);
      await request(http).delete(`/v1/waitlist-entries/${ee.id}`).set(e.auth).expect(204);
      await request(http).delete(`/v1/waitlist-entries/${ef.id}`).set(owner.auth).expect(204);
      expect(problem(await request(http).delete(`/v1/waitlist-entries/${ef.id}`).set(f.auth).expect(409)).code).toBe('WAITLIST_INVALID_STATE');
      const statuses = (await pool.query('SELECT id, status FROM waitlist_entries WHERE id = ANY($1)', [[ee.id, ef.id]])).rows;
      expect(Object.fromEntries(statuses.map((r: { id: string; status: string }) => [r.id, r.status]))).toEqual({ [ee.id]: 'left', [ef.id]: 'removed' });
    });

    it('expired offers pass on (on accept and in the sweep); raised capacity goes to the queue first', async () => {
      const [a, b, c, d] = [await signUp(), await signUp(), await signUp(), await signUp()];
      const { sessionId } = await makeSession(owner, club, { capacity: 1 });
      const first = BookingView.parse((await book(a, sessionId).expect(201)).body);
      const eb = WaitlistEntryView.parse((await join(b.auth, sessionId).expect(201)).body);
      const ec = WaitlistEntryView.parse((await join(c.auth, sessionId).expect(201)).body);
      const ed = WaitlistEntryView.parse((await join(d.auth, sessionId).expect(201)).body);
      await cancel(a.auth, first.id).expect(200); // b is offered

      await pool.query(`UPDATE waitlist_entries SET offer_expires_at = now() - interval '1 second' WHERE id = $1`, [eb.id]);
      expect(problem(await entry(b.auth, eb.id, 'accept').expect(409)).code).toBe('OFFER_EXPIRED');
      const status = async (id: string) => (await pool.query<{ status: string }>('SELECT status FROM waitlist_entries WHERE id = $1', [id])).rows[0]!.status;
      expect([await status(eb.id), await status(ec.id)]).toEqual(['expired', 'offered']);

      await pool.query(`UPDATE waitlist_entries SET offer_expires_at = now() - interval '1 second' WHERE id = $1`, [ec.id]);
      const swept = await app.get(BookingsSweeper).run();
      expect(swept.expiredOffers).toBe(1);
      expect([await status(ec.id), await status(ed.id)]).toEqual(['expired', 'offered']);
      expect((await seats(sessionId)).reserved_count).toBe(1);

      // Raising capacity: new seats go to waiting entries before anyone else.
      const e = await signUp();
      const ee = WaitlistEntryView.parse((await join(e.auth, sessionId).expect(201)).body);
      await request(http).patch(`/v1/sessions/${sessionId}`).set(owner.auth).send({ capacity: 3 }).expect(200);
      expect(await status(ee.id)).toBe('offered');
      expect(await seats(sessionId)).toEqual({ reserved_count: 2, capacity: 3 });
      await book(await signUp(), sessionId).expect(201); // the third seat was free for anyone
    });

    it('unbookable sessions: released seats return to the pool; staff can offer once bookable; late offers are refused', async () => {
      const [a, b, c] = [await signUp(), await signUp(), await signUp()];
      const { sessionId, activityId } = await makeSession(owner, club, { capacity: 1 });
      const first = BookingView.parse((await book(a, sessionId).expect(201)).body);
      const eb = WaitlistEntryView.parse((await join(b.auth, sessionId).expect(201)).body);

      await pool.query(`UPDATE clubs SET verification_status = 'unverified' WHERE id = $1`, [club.clubId]);
      await request(http).post(`/v1/bookings/${first.id}/reject`).set(owner.auth).send({}).expect(200);
      await pool.query(`UPDATE clubs SET verification_status = 'verified' WHERE id = $1`, [club.clubId]);
      expect((await seats(sessionId)).reserved_count).toBe(0); // not offered while unbookable

      const manual = WaitlistEntryView.parse((await entry(owner.auth, eb.id, 'offer').expect(200)).body);
      expect(manual.status).toBe('offered');
      expect(problem(await entry(owner.auth, eb.id, 'offer').expect(409)).code).toBe('WAITLIST_INVALID_STATE');
      await request(http).post(`/v1/activities/${activityId}/unpublish`).set(owner.auth).expect(200);
      expect(problem(await entry(b.auth, eb.id, 'accept').expect(422)).code).toBe('SESSION_NOT_BOOKABLE');
      expect((await seats(sessionId)).reserved_count).toBe(0);
      await request(http).post(`/v1/activities/${activityId}/publish`).set(owner.auth).expect(200);

      // Within the 2-hour cutoff a freed seat is not offered: it returns to open booking (Q-28).
      const soon = await makeSession(owner, club, { capacity: 1, startsInHours: 1 });
      const s1 = BookingView.parse((await book(a, soon.sessionId).expect(201)).body);
      const ec = WaitlistEntryView.parse((await join(c.auth, soon.sessionId).expect(201)).body);
      await cancel(a.auth, s1.id).expect(200);
      expect((await pool.query('SELECT status FROM waitlist_entries WHERE id = $1', [ec.id])).rows[0].status).toBe('waiting');
      expect((await seats(soon.sessionId)).reserved_count).toBe(0);
      expect(problem(await entry(owner.auth, ec.id, 'offer').expect(422)).code).toBe('SESSION_NOT_BOOKABLE');
      expect(problem(await entry(owner.auth, randomUUID(), 'offer').expect(404)).code).toBe('NOT_FOUND');
    });
  });

  // -------------------------------------------------- session cancel, sweeps, history

  describe('cascades and sweeps', () => {
    let owner: Account;
    let club: { clubId: string; locationId: string };

    beforeAll(async () => {
      owner = await signUp('club');
      club = await makeClub(owner);
    });

    it('cancelling a session cancels its bookings and waitlist; explorers still see their booking', async () => {
      const [a, b, c, d] = [await signUp(), await signUp(), await signUp(), await signUp()];
      const { sessionId, activityId } = await makeSession(owner, club, { capacity: 2 });
      const ba = BookingView.parse((await book(a, sessionId).expect(201)).body);
      const bb = BookingView.parse((await book(b, sessionId).expect(201)).body);
      await approve(owner.auth, ba.id).expect(200);
      const ec = WaitlistEntryView.parse((await join(c.auth, sessionId).expect(201)).body);
      const ed = WaitlistEntryView.parse((await join(d.auth, sessionId).expect(201)).body);
      await cancel(b.auth, bb.id).expect(200); // c is offered

      await request(http).post(`/v1/sessions/${sessionId}/cancel`).set(owner.auth).send({ reason: 'Storm warning' }).expect(200);
      const mine = BookingView.parse((await request(http).get(`/v1/bookings/${ba.id}`).set(a.auth).expect(200)).body);
      expect(mine).toMatchObject({ status: 'cancelled', cancelledBy: 'club', reason: 'Storm warning', session: { status: 'cancelled' } });
      const entries = (await pool.query('SELECT status FROM waitlist_entries WHERE id = ANY($1)', [[ec.id, ed.id]])).rows.map((r: { status: string }) => r.status);
      expect(entries).toEqual(['expired', 'expired']);
      expect((await seats(sessionId)).reserved_count).toBe(0);
      const events = (await pool.query('SELECT from_status, to_status, actor FROM booking_events WHERE booking_id = $1 ORDER BY created_at DESC LIMIT 1', [ba.id])).rows[0];
      expect(events).toEqual({ from_status: 'approved', to_status: 'cancelled', actor: 'club' });

      // Unpublished activity: the public gets 404, the explorer still sees their bookings.
      const other = await makeSession(owner, club);
      const bo = BookingView.parse((await book(a, other.sessionId).expect(201)).body);
      await request(http).post(`/v1/activities/${other.activityId}/unpublish`).set(owner.auth).expect(200);
      await request(http).get(`/v1/activities/${other.activityId}`).expect(404);
      await request(http).get(`/v1/bookings/${bo.id}`).set(a.auth).expect(200);
      expect(activityId).toBeTruthy();
    });

    it('the sweep expires pending bookings and waitlists at the start and completes ended sessions', async () => {
      const [a, b, c] = [await signUp(), await signUp(), await signUp()];
      const { sessionId } = await makeSession(owner, club, { capacity: 2 });
      const pending = BookingView.parse((await book(a, sessionId).expect(201)).body);
      const kept = BookingView.parse((await book(b, sessionId).expect(201)).body);
      await approve(owner.auth, kept.id).expect(200);
      const ec = WaitlistEntryView.parse((await join(c.auth, sessionId).expect(201)).body);

      await pool.query(`UPDATE activity_sessions SET starts_at = now() - interval '1 minute' WHERE id = $1`, [sessionId]);
      expect(problem(await approve(owner.auth, pending.id).expect(409)).code).toBe('BOOKING_INVALID_STATE'); // the clock decides, not the sweep
      const result = await app.get(BookingsSweeper).run();
      expect(result.expiredBookings).toBeGreaterThanOrEqual(1);
      const status = async (id: string) => BookingView.parse((await request(http).get(`/v1/bookings/${id}`).set(owner.auth).expect(200)).body).status;
      expect([await status(pending.id), await status(kept.id)]).toEqual(['expired', 'approved']);
      expect((await pool.query('SELECT status FROM waitlist_entries WHERE id = $1', [ec.id])).rows[0].status).toBe('expired');
      expect((await seats(sessionId)).reserved_count).toBe(1);

      await pool.query(`UPDATE activity_sessions SET ends_at = now() - interval '1 minute' WHERE id = $1`, [sessionId]);
      expect((await app.get(BookingsSweeper).run()).completedSessions).toBeGreaterThanOrEqual(1);
      expect((await pool.query('SELECT status FROM activity_sessions WHERE id = $1', [sessionId])).rows[0].status).toBe('completed');
    });

    it('series edits keep sessions that have booking history', async () => {
      const explorer = await signUp();
      const activity = (await pool.query(`SELECT id FROM activities WHERE club_id = $1 AND status = 'published' LIMIT 1`, [club.clubId])).rows[0].id as string;
      const series = (
        await request(http)
          .post(`/v1/activities/${activity}/series`)
          .set(owner.auth)
          .send({ frequency: 'daily', startsOn: inHours(24).slice(0, 10), endsOn: inHours(24 * 6).slice(0, 10), localStartTime: '10:00', durationMinutes: 60, timezone: 'Europe/Budapest', capacity: 3 })
          .expect(201)
      ).body as { id: string };
      const { rows } = await pool.query<{ id: string }>('SELECT id FROM activity_sessions WHERE series_id = $1 ORDER BY starts_at LIMIT 1', [series.id]);
      const target = rows[0]!.id;
      const b = BookingView.parse((await book(explorer, target).expect(201)).body);
      await cancel(explorer.auth, b.id).expect(200); // history only: no seat held
      await request(http).patch(`/v1/series/${series.id}`).set(owner.auth).send({ localStartTime: '11:00' }).expect(200);
      expect((await pool.query('SELECT 1 FROM activity_sessions WHERE id = $1', [target])).rowCount).toBe(1);
    });

    it('anonymization cancels future bookings and waitlist entries, passing seats on, and keeps history', async () => {
      const leaver = await signUp('explorer', 'Leaving Lea');
      const next = await signUp();
      const full = await makeSession(owner, club, { capacity: 1 });
      const past = await makeSession(owner, club);
      const pastBooking = BookingView.parse((await book(leaver, past.sessionId).expect(201)).body);
      await approve(owner.auth, pastBooking.id).expect(200);
      await pool.query(`UPDATE activity_sessions SET starts_at = now() - interval '3 days', ends_at = now() - interval '3 days' + interval '1 hour' WHERE id = $1`, [past.sessionId]);
      const future = BookingView.parse((await book(leaver, full.sessionId).expect(201)).body);
      const waiting = WaitlistEntryView.parse((await join(next.auth, full.sessionId).expect(201)).body);
      const otherFull = await makeSession(owner, club, { capacity: 1 });
      await book(next, otherFull.sessionId).expect(201);
      const leaverWaits = WaitlistEntryView.parse((await join(leaver.auth, otherFull.sessionId).expect(201)).body);

      await request(http).post('/v1/me/deletion').set(leaver.auth).send({ password: PASSWORD }).expect(200);
      await pool.query(`UPDATE users SET deletion_requested_at = now() - interval '30 days' WHERE id = $1`, [leaver.id]);
      await app.get(AccountsService).anonymizeDueAccounts();

      const futureView = BookingView.parse((await request(http).get(`/v1/bookings/${future.id}`).set(owner.auth).expect(200)).body);
      expect(futureView).toMatchObject({ status: 'cancelled', cancelledBy: 'system', explorer: { displayName: 'Deleted user', phone: null } });
      expect((await pool.query('SELECT status FROM waitlist_entries WHERE id = $1', [waiting.id])).rows[0].status).toBe('offered');
      expect((await pool.query('SELECT status FROM waitlist_entries WHERE id = $1', [leaverWaits.id])).rows[0].status).toBe('left');
      const history = BookingView.parse((await request(http).get(`/v1/bookings/${pastBooking.id}`).set(owner.auth).expect(200)).body);
      expect(history).toMatchObject({ status: 'approved', explorer: { displayName: 'Deleted user' } });
    });
  });

  // ---------------------------------------------------------------- attendance

  describe('participation (UI-UX plan P0.1)', () => {
    it('one call shows each session’s booking, attendance and waitlist state for the caller only', async () => {
      const owner = await signUp('club');
      const club = await makeClub(owner);
      const [a, b] = [await signUp(), await signUp()];
      const full = await makeSession(owner, club, { capacity: 1 });
      const soon = await makeSession(owner, club, { startsInHours: 0.5 });
      const untouched = await makeSession(owner, club);
      const mine = (who: Account, ids: string[]) =>
        request(http).get('/v1/me/participation').query(ids.map((id) => `sessionId=${id}`).join('&')).set(who.auth);

      const pending = BookingView.parse((await book(a, full.sessionId).expect(201)).body);
      const waiting = WaitlistEntryView.parse((await join(b.auth, full.sessionId).expect(201)).body);
      const ids = [full.sessionId, soon.sessionId, untouched.sessionId];

      expect(ParticipationList.parse((await mine(a, ids).expect(200)).body).data).toEqual([
        { sessionId: full.sessionId, booking: { id: pending.id, status: 'pending', attendance: null }, waitlist: null },
      ]);
      expect(ParticipationList.parse((await mine(b, ids).expect(200)).body).data).toEqual([
        { sessionId: full.sessionId, booking: null, waitlist: { id: waiting.id, status: 'waiting', position: 1, offerExpiresAt: null } },
      ]);

      // A frees the seat: B now holds an offer with a deadline; A sees the cancellation.
      await cancel(a.auth, pending.id).expect(200);
      const offer = ParticipationList.parse((await mine(b, [full.sessionId]).expect(200)).body).data[0]!;
      expect(offer.waitlist).toMatchObject({ status: 'offered', position: null });
      expect(Date.parse(offer.waitlist!.offerExpiresAt!)).toBeGreaterThan(Date.now());
      expect(ParticipationList.parse((await mine(a, [full.sessionId]).expect(200)).body).data[0]!.booking?.status).toBe('cancelled');

      // Attendance comes from attendance records (FD-12).
      const approved = BookingView.parse((await book(a, soon.sessionId).expect(201)).body);
      await approve(owner.auth, approved.id).expect(200);
      await request(http).put(`/v1/bookings/${approved.id}/attendance`).set(owner.auth).send({ status: 'present' }).expect(200);
      expect(ParticipationList.parse((await mine(a, [soon.sessionId]).expect(200)).body).data[0]!.booking).toEqual({
        id: approved.id,
        status: 'approved',
        attendance: 'present',
      });

      // Explorers only; ids are validated and capped.
      await mine(owner, ids).expect(403);
      await request(http).get('/v1/me/participation').query({ sessionId: full.sessionId }).expect(401);
      await mine(a, ['not-a-uuid']).expect(400);
      await request(http).get('/v1/me/participation').set(a.auth).expect(400);
      await mine(a, Array.from({ length: 51 }, () => randomUUID())).expect(400);
    });
  });

  describe('club sessions by date (UI-UX plan P3.1)', () => {
    it('lists every activity’s sessions in range, soonest first, with live counts, for bookings or activities staff', async () => {
      const owner = await signUp('club');
      const club = await makeClub(owner);
      const [a, b, c] = [await signUp(), await signUp(), await signUp()];
      const today = await makeSession(owner, club, { capacity: 2, startsInHours: 0.5, title: 'Today session' });
      const tomorrow = await makeSession(owner, club, { startsInHours: 30, title: 'Tomorrow session' });
      await makeSession(owner, club, { startsInHours: 24 * 40, title: 'Far session' });

      const approved = BookingView.parse((await book(a, today.sessionId).expect(201)).body);
      await approve(owner.auth, approved.id).expect(200);
      await request(http).put(`/v1/bookings/${approved.id}/attendance`).set(owner.auth).send({ status: 'present' }).expect(200);
      await book(b, today.sessionId).expect(201);
      await join(c.auth, today.sessionId).expect(201);

      const range = { from: new Date(Date.now() - HOUR).toISOString(), to: new Date(Date.now() + 2 * DAY).toISOString() };
      const list = (auth: Auth, query: Record<string, unknown> = range) => request(http).get(`/v1/clubs/${club.clubId}/sessions`).query(query).set(auth);
      const page = ClubSessionPage.parse((await list(owner.auth).expect(200)).body);
      expect(page.data.map((x) => [x.id, x.activity.title])).toEqual([
        [today.sessionId, 'Today session'],
        [tomorrow.sessionId, 'Tomorrow session'],
      ]);
      expect(page.data[0]).toMatchObject({ capacity: 2, availableSeats: 0, counts: { pending: 1, approved: 1, checkedIn: 1, waitlist: 1 } });
      expect(page.data[1]!.counts).toEqual({ pending: 0, approved: 0, checkedIn: 0, waitlist: 0 });

      // Pages without repeats.
      const first = ClubSessionPage.parse((await list(owner.auth, { ...range, limit: 1 }).expect(200)).body);
      expect(first.page.hasMore).toBe(true);
      const second = ClubSessionPage.parse((await list(owner.auth, { ...range, limit: 1, cursor: first.page.nextCursor }).expect(200)).body);
      expect(second.data.map((x) => x.id)).toEqual([tomorrow.sessionId]);

      // Who may see it.
      const [viewer, booker] = [await signUp('club'), await signUp('club')];
      await addManager(owner, club.clubId, viewer, ['club.profile']);
      await addManager(owner, club.clubId, booker, ['bookings.manage']);
      await list(booker.auth).expect(200);
      await list(viewer.auth).expect(403);
      await list(a.auth).expect(403);
      await request(http).get(`/v1/clubs/${club.clubId}/sessions`).query(range).expect(401);

      // The range is required, ordered and at most 31 days.
      await list(owner.auth, { from: range.to, to: range.from }).expect(400);
      await list(owner.auth, { from: range.from, to: new Date(Date.now() + 40 * DAY).toISOString() }).expect(400);
      await request(http).get(`/v1/clubs/${club.clubId}/sessions`).set(owner.auth).expect(400);
    });
  });

  describe('attendance (BR-ATT-1..2)', () => {
    it('participants, manual records, ticket check-in and the window', async () => {
      const owner = await signUp('club');
      const club = await makeClub(owner);
      const [a, b] = [await signUp('explorer', 'Ann'), await signUp('explorer', 'Ben')];
      const { sessionId } = await makeSession(owner, club, { startsInHours: 0.5 });
      const ba = BookingView.parse((await book(a, sessionId).expect(201)).body);
      const bb = BookingView.parse((await book(b, sessionId).expect(201)).body);
      await approve(owner.auth, ba.id).expect(200);

      const participants = ParticipantPage.parse((await request(http).get(`/v1/sessions/${sessionId}/participants`).set(owner.auth).expect(200)).body);
      expect(participants.data.map((p) => [p.bookingId, p.explorer.displayName, p.attendance])).toEqual([[ba.id, 'Ann', null]]);

      expect(problem(await request(http).put(`/v1/bookings/${bb.id}/attendance`).set(owner.auth).send({ status: 'present' }).expect(409)).code).toBe('BOOKING_INVALID_STATE');
      const absent = AttendanceView.parse((await request(http).put(`/v1/bookings/${ba.id}/attendance`).set(owner.auth).send({ status: 'absent' }).expect(200)).body);
      expect(absent).toMatchObject({ status: 'absent', method: 'manual' });
      await request(http).put(`/v1/bookings/${ba.id}/attendance`).set(owner.auth).send({ status: 'late' }).expect(400);

      const ticket = TicketView.parse((await request(http).get(`/v1/bookings/${ba.id}/ticket`).set(a.auth).expect(200)).body);
      const checkIn = (code: string) => request(http).post(`/v1/sessions/${sessionId}/check-ins`).set(owner.auth).send({ ticketCode: code });
      const first = CheckInResult.parse((await checkIn(ticket.ticketCode.toLowerCase()).expect(200)).body);
      expect(first).toMatchObject({ bookingId: ba.id, alreadyCheckedIn: false, attendance: { status: 'present', method: 'ticket' } });
      expect(CheckInResult.parse((await checkIn(ticket.ticketCode).expect(200)).body).alreadyCheckedIn).toBe(true);
      // Typed with a hyphen or a space in the middle, the code still matches.
      expect(CheckInResult.parse((await checkIn(`${ticket.ticketCode.slice(0, 4)}-${ticket.ticketCode.slice(4)}`).expect(200)).body).alreadyCheckedIn).toBe(true);
      expect(CheckInResult.parse((await checkIn(`${ticket.ticketCode.slice(0, 4)} ${ticket.ticketCode.slice(4)}`).expect(200)).body).alreadyCheckedIn).toBe(true);
      expect(problem(await checkIn('A'.repeat(26)).expect(422)).code).toBe('TICKET_NOT_VALID');
      // A ticket issued before FD-17 keeps its 26-character code, and it still checks in.
      const legacy = 'K7Q2M4XZ3P3R5T6VW6YB2C4DFG';
      await pool.query(`UPDATE bookings SET ticket_code = $1 WHERE id = $2`, [legacy, ba.id]);
      expect(CheckInResult.parse((await checkIn(legacy.toLowerCase()).expect(200)).body).bookingId).toBe(ba.id);
      await pool.query(`UPDATE bookings SET ticket_code = $1 WHERE id = $2`, [ticket.ticketCode, ba.id]);
      await checkIn('short').expect(400);

      // Another session's ticket does not work here.
      const other = await makeSession(owner, club, { startsInHours: 0.5 });
      const bo = BookingView.parse((await book(b, other.sessionId).expect(201)).body);
      await approve(owner.auth, bo.id).expect(200);
      const otherTicket = TicketView.parse((await request(http).get(`/v1/bookings/${bo.id}/ticket`).set(b.auth).expect(200)).body);
      expect(problem(await checkIn(otherTicket.ticketCode).expect(422)).code).toBe('TICKET_NOT_VALID');

      // The window: closed more than 7 days after the end, and more than 1 hour before the start.
      await pool.query(`UPDATE activity_sessions SET starts_at = now() - interval '9 days', ends_at = now() - interval '8 days' WHERE id = $1`, [sessionId]);
      expect(problem(await request(http).put(`/v1/bookings/${ba.id}/attendance`).set(owner.auth).send({ status: 'present' }).expect(422)).code).toBe('ATTENDANCE_WINDOW_CLOSED');
      await pool.query(`UPDATE activity_sessions SET starts_at = now() + interval '3 hours', ends_at = now() + interval '4 hours' WHERE id = $1`, [sessionId]);
      expect(problem(await checkIn(ticket.ticketCode).expect(422)).code).toBe('ATTENDANCE_WINDOW_CLOSED');
      expect(DAY).toBeGreaterThan(0);
    });
  });

  // --------------------------------------------------------------- idempotency

  describe('Idempotency-Key (API_STANDARDS §11)', () => {
    let owner: Account;
    let club: { clubId: string; locationId: string };

    beforeAll(async () => {
      owner = await signUp('club');
      club = await makeClub(owner);
    });

    it('replays the original response, rejects reuse with another body, and is scoped per user', async () => {
      const [a, b] = [await signUp(), await signUp()];
      const { sessionId } = await makeSession(owner, club);
      const key = randomUUID();
      const post = (who: Account, body: Record<string, unknown>) =>
        request(http).post(`/v1/sessions/${sessionId}/bookings`).set(who.auth).set('Idempotency-Key', key).send(body);
      const first = await post(a, { note: 'hi' }).expect(201);
      expect(first.headers['idempotent-replayed']).toBeUndefined();
      const again = await post(a, { note: 'hi' }).expect(201);
      expect(again.headers['idempotent-replayed']).toBe('true');
      expect(again.body.id).toBe(first.body.id);
      expect(problem(await post(a, { note: 'other' }).expect(422)).code).toBe('IDEMPOTENCY_KEY_REUSED');

      // Same key, another explorer: their own booking, not a replay of a's.
      const theirs = await post(b, { note: 'hi' }).expect(201);
      expect(theirs.body.id).not.toBe(first.body.id);
      expect(theirs.headers['idempotent-replayed']).toBeUndefined();
      expect((await pool.query('SELECT count(*)::int AS n FROM bookings WHERE session_id = $1', [sessionId])).rows[0].n).toBe(2);

      // Errors are replayed too (4xx are final): the same key keeps answering BOOKING_EXISTS.
      const dupKey = randomUUID();
      const dup = () => request(http).post(`/v1/sessions/${sessionId}/bookings`).set(a.auth).set('Idempotency-Key', dupKey).send({});
      expect(problem(await dup().expect(409)).code).toBe('BOOKING_EXISTS');
      const replayed = await dup().expect(409);
      expect(replayed.headers['idempotent-replayed']).toBe('true');
      expect(problem(replayed)).toMatchObject({ code: 'BOOKING_EXISTS', type: '/problems/booking-exists', title: 'Already booked' });
      await request(http).post(`/v1/sessions/${sessionId}/bookings`).set(a.auth).set('Idempotency-Key', 'é').send({}).expect(400);
    });

    it('concurrent retries with one key create one booking', async () => {
      const explorer = await signUp();
      const { sessionId } = await makeSession(owner, club, { capacity: 10 });
      const key = randomUUID();
      const results = await Promise.all(
        Array.from({ length: 8 }, () => request(http).post(`/v1/sessions/${sessionId}/bookings`).set(explorer.auth).set('Idempotency-Key', key).send({})),
      );
      for (const res of results) expect([201, 409]).toContain(res.status);
      for (const res of results.filter((r) => r.status === 409)) expect(problem(res).code).toMatch(/^(IDEMPOTENCY_KEY_IN_USE|BOOKING_EXISTS)$/);
      expect((await pool.query('SELECT count(*)::int AS n FROM bookings WHERE session_id = $1', [sessionId])).rows[0].n).toBe(1);
    });
  });

  // ----------------------------------------------------------- recommendations

  it('recommendations leave out activities the explorer already booked', async () => {
    const owner = await signUp('club');
    const club = await makeClub(owner);
    const explorer = await signUp();
    const booked = await makeSession(owner, club, { title: 'Already mine', categoryId: MUSIC });
    const fresh = await makeSession(owner, club, { title: 'Something new', categoryId: MUSIC });
    await pool.query('INSERT INTO user_interests (user_id, category_id) VALUES ($1, $2)', [explorer.id, MUSIC]);
    await book(explorer, booked.sessionId).expect(201);
    const recs = RecommendationList.parse((await request(http).get('/v1/activities/recommended?limit=50').set(explorer.auth).expect(200)).body);
    const ids = recs.data.map((r) => r.id);
    expect(ids[0]).toBe(fresh.activityId); // the only unbooked Music activity ranks first
    expect(ids).not.toContain(booked.activityId);
  });
});

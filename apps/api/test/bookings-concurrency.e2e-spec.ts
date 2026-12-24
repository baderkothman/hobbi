import type { NestExpressApplication } from '@nestjs/platform-express';
import { InMemoryMailTransport } from '@nestjs/mail';
import { BookingView, ProblemDetails, WaitlistEntryView } from '@hobbi/validation';
import type { Pool } from 'pg';
import request from 'supertest';
import { PG_POOL } from '../src/database/database.module.js';
import { MailTransportHolder } from '../src/infrastructure/mail/mail.module.js';
import { type Account, bookingFixtures } from './support/booking-fixtures.js';
import { createTestApp } from './support/test-app.js';

const code = (res: request.Response) => ProblemDetails.parse(res.body).code;
const tally = (responses: request.Response[]) =>
  responses.reduce<Record<string, number>>((acc, res) => {
    const key = res.status < 300 ? String(res.status) : `${res.status} ${code(res)}`;
    acc[key] = (acc[key] ?? 0) + 1;
    return acc;
  }, {});

/**
 * DATABASE_DESIGN §8 proof plan, through the real HTTP stack and PostgreSQL (no mocks). Requests
 * really overlap: the app's pool serves them concurrently. After every case the reconciliation
 * query must find no session whose `reserved_count` differs from its held seats.
 */
describe('Booking capacity under concurrency (DATABASE_DESIGN §8)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<NestExpressApplication['getHttpServer']>;
  let pool: Pool;
  let mail: InMemoryMailTransport;
  const fx = bookingFixtures(() => ({ http, pool, mail }));
  let owner: Account;
  let club: { clubId: string; locationId: string };
  let explorers: Account[];

  beforeAll(async () => {
    app = await createTestApp({ DATABASE_POOL_MAX: '20' });
    http = app.getHttpServer();
    pool = app.get(PG_POOL);
    mail = app.get(MailTransportHolder).transport as InMemoryMailTransport;
    await pool.query('TRUNCATE users, clubs CASCADE');
    owner = await fx.signUp('club');
    club = await fx.makeClub(owner);
    explorers = [];
    for (let i = 0; i < 50; i++) explorers.push(await fx.signUp());
  }, 120_000);
  afterEach(async () => {
    expect(await fx.reconcile()).toEqual([]);
  });
  afterAll(async () => {
    await pool.query('TRUNCATE users, clubs CASCADE');
    await app.close();
  });

  it('1. 50 explorers race for 10 seats: exactly 10 bookings, 40 SESSION_FULL', async () => {
    const { sessionId } = await fx.makeSession(owner, club, { capacity: 10 });
    const results = await Promise.all(explorers.map((e) => fx.book(e, sessionId)));
    expect(tally(results)).toEqual({ '201': 10, '409 SESSION_FULL': 40 });
    expect(await fx.seats(sessionId)).toEqual({ reserved_count: 10, capacity: 10 });
  });

  it('2. 20 duplicate requests from one explorer: exactly 1 booking', async () => {
    const { sessionId } = await fx.makeSession(owner, club, { capacity: 10 });
    const results = await Promise.all(Array.from({ length: 20 }, () => fx.book(explorers[0]!, sessionId)));
    expect(tally(results)).toEqual({ '201': 1, '409 BOOKING_EXISTS': 19 });
    expect((await fx.seats(sessionId)).reserved_count).toBe(1);
  });

  it('3. cancellations racing new bookings keep the invariant (20 rounds)', async () => {
    const { sessionId } = await fx.makeSession(owner, club, { capacity: 5 });
    const holders = new Map<string, string>(); // explorer id -> active booking id
    for (const e of explorers.slice(0, 5)) holders.set(e.id, BookingView.parse((await fx.book(e, sessionId).expect(201)).body).id);
    for (let round = 0; round < 20; round++) {
      const leaving = [...holders.entries()].slice(0, 2);
      const arriving = explorers.filter((e) => !holders.has(e.id)).slice(round % 10, (round % 10) + 4);
      const results = await Promise.all([
        ...leaving.map(([, id]) => request(http).post(`/v1/bookings/${id}/cancel`).set(explorers.find((e) => holders.get(e.id) === id)!.auth).send({})),
        ...arriving.map((e) => fx.book(e, sessionId)),
      ]);
      for (const res of results) expect([200, 201, 409]).toContain(res.status);
      for (const [explorerId] of leaving) holders.delete(explorerId);
      results.slice(leaving.length).forEach((res, i) => {
        if (res.status === 201) holders.set(arriving[i]!.id, (res.body as { id: string }).id);
      });
      expect(await fx.reconcile()).toEqual([]);
      expect((await fx.seats(sessionId)).reserved_count).toBe(holders.size);
    }
  });

  it('4. seats freed by racing cancellations go to exactly one waiting entry each', async () => {
    const { sessionId } = await fx.makeSession(owner, club, { capacity: 3 });
    const booked = [];
    for (const e of explorers.slice(10, 13)) booked.push({ e, id: BookingView.parse((await fx.book(e, sessionId).expect(201)).body).id });
    const waiting = [];
    for (const e of explorers.slice(13, 18)) waiting.push(WaitlistEntryView.parse((await request(http).post(`/v1/sessions/${sessionId}/waitlist-entries`).set(e.auth).expect(201)).body));
    const results = await Promise.all(booked.map(({ e, id }) => request(http).post(`/v1/bookings/${id}/cancel`).set(e.auth).send({})));
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    const { rows } = await pool.query<{ id: string; status: string }>('SELECT id, status FROM waitlist_entries WHERE session_id = $1 ORDER BY created_at, id', [sessionId]);
    // First in, first out: the three oldest entries hold the offers.
    expect(rows.map((r) => r.status)).toEqual(['offered', 'offered', 'offered', 'waiting', 'waiting']);
    expect(rows.map((r) => r.id)).toEqual(waiting.map((w) => w.id));
    expect((await fx.seats(sessionId)).reserved_count).toBe(3);
  });

  it('an offer that lands while a booking waits for its seat claim is caught: never two seats for one explorer', async () => {
    // Deterministic interleaving: another connection holds the session row lock, the booking runs
    // its offer pre-check and blocks in the seat claim, then the offer commits and the lock goes.
    const { sessionId } = await fx.makeSession(owner, club, { capacity: 3 });
    const explorer = explorers[45]!;
    const { rows } = await pool.query<{ id: string }>(`INSERT INTO waitlist_entries (session_id, user_id) VALUES ($1, $2) RETURNING id`, [sessionId, explorer.id]);
    const entryId = rows[0]!.id;
    const holder = await pool.connect();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT 1 FROM activity_sessions WHERE id = $1 FOR UPDATE', [sessionId]);
      const pending = fx.book(explorer, sessionId).then((res) => res);
      let blocked = false;
      for (let i = 0; i < 200 && !blocked; i++) {
        const waiting = await pool.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query LIKE '%SET reserved_count = s.reserved_count + 1%'`,
        );
        blocked = waiting.rows[0]!.n > 0;
        if (!blocked) await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(blocked).toBe(true);
      // What a staff offer does, under the same lock.
      await holder.query(`UPDATE waitlist_entries SET status = 'offered', offered_at = now(), offer_expires_at = now() + interval '1 hour' WHERE id = $1`, [entryId]);
      await holder.query('UPDATE activity_sessions SET reserved_count = reserved_count + 1 WHERE id = $1', [sessionId]);
      await holder.query('COMMIT');
      const res = await pending;
      expect(res.status).toBe(409);
      expect(code(res)).toBe('WAITLIST_OFFER_PENDING');
    } finally {
      holder.release();
    }
    const held = await pool.query(
      `SELECT (SELECT count(*)::int FROM bookings WHERE session_id = $1 AND explorer_id = $2 AND status IN ('pending', 'approved'))
            + (SELECT count(*)::int FROM waitlist_entries WHERE session_id = $1 AND user_id = $2 AND status = 'offered') AS seats`,
      [sessionId, explorer.id],
    );
    expect(held.rows[0].seats).toBe(1);
    expect((await fx.seats(sessionId)).reserved_count).toBe(1);
  });

  it('5. capacity cuts racing bookings never break the CHECK constraint', async () => {
    for (let round = 0; round < 10; round++) {
      const { sessionId } = await fx.makeSession(owner, club, { capacity: 8 });
      const results = await Promise.all([
        ...explorers.slice(20, 30).map((e) => fx.book(e, sessionId)),
        request(http).patch(`/v1/sessions/${sessionId}`).set(owner.auth).send({ capacity: 4 }),
      ]);
      for (const res of results) expect(res.status).toBeLessThan(500);
      const patch = results.at(-1)!;
      expect(patch.status === 200 || code(patch) === 'CAPACITY_BELOW_RESERVED').toBe(true);
      const { reserved_count, capacity } = await fx.seats(sessionId);
      expect(reserved_count).toBeLessThanOrEqual(capacity);
      expect(results.filter((r) => r.status === 201)).toHaveLength(reserved_count);
    }
  });
});

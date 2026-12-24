import type { NestExpressApplication } from '@nestjs/platform-express';
import { InMemoryMailTransport } from '@nestjs/mail';
import { ActivityStatsPage, BookingStats, BookingView, ClubOverview, FollowerStats, ParticipantStats, PersonPage, ProblemDetails } from '@hobbi/validation';
import type { Pool } from 'pg';
import request from 'supertest';
import { PG_POOL } from '../src/database/database.module.js';
import { MailTransportHolder } from '../src/infrastructure/mail/mail.module.js';
import { AccountsService } from '../src/modules/accounts/accounts.service.js';
import { type Account, bookingFixtures, PASSWORD } from './support/booking-fixtures.js';
import { clearOutbox } from './support/test-database.js';
import { createTestApp } from './support/test-app.js';

const problem = (res: request.Response) => ProblemDetails.parse(res.body);

/** RFC 4180 parser for the tests: the BOM, quoted cells, doubled quotes, CRLF rows. */
function parseCsv(text: string): string[][] {
  expect(text.charCodeAt(0)).toBe(0xfeff);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 1; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\r' && text[i + 1] === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else cell += c;
  }
  return rows;
}

describe('Analytics and exports (M12)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<NestExpressApplication['getHttpServer']>;
  let pool: Pool;
  let mail: InMemoryMailTransport;
  const fx = bookingFixtures(() => ({ http, pool, mail }));
  const { signUp, makeClub, makeSession, addManager, book } = fx;

  let owner: Account;
  let exporter: Account; // exports.download only
  let analyst: Account; // exports.download, analytics.view, bookings.manage
  let clubId: string;
  const e: Record<string, Account> = {};
  // Set in beforeAll from the database's UTC date, so a run that crosses midnight stays consistent.
  let range = { from: '', to: '' };
  let day = (offset: number) => offset.toString();

  const get = (who: Account, path: string, query: Record<string, string> = range) => request(http).get(`/v1/clubs/${clubId}${path}`).query(query).set(who.auth);
  const csv = async (who: Account, path: string, query: Record<string, string> = range) => {
    const res = await get(who, path, query).expect(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['cache-control']).toContain('no-store');
    return parseCsv(res.text);
  };
  const auditRows = async (action: string) =>
    (await pool.query<{ metadata: Record<string, unknown> }>('SELECT metadata FROM audit_logs WHERE action = $1 AND club_id = $2 ORDER BY created_at', [action, clubId])).rows;

  beforeAll(async () => {
    app = await createTestApp();
    http = app.getHttpServer();
    pool = app.get(PG_POOL);
    mail = app.get(MailTransportHolder).transport as InMemoryMailTransport;
    await pool.query('TRUNCATE users, clubs, audit_logs CASCADE');
    await clearOutbox(pool);

    owner = await signUp('club', 'Owner');
    const club = await makeClub(owner);
    clubId = club.clubId;
    exporter = await signUp('club', 'Exporter');
    analyst = await signUp('club', 'Analyst');
    await addManager(owner, clubId, exporter, ['exports.download']);
    await addManager(owner, clubId, analyst, ['exports.download', 'analytics.view', 'bookings.manage']);
    for (const n of ['e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7', 'e8', 'f1', 'f2', 'f3', 'm1']) e[n] = await signUp('explorer', n);
    await request(http).patch('/v1/me').set(e.e1!.auth).send({ phone: '+36301234567' }).expect(200);
    await request(http).patch('/v1/me').set(e.e7!.auth).send({ phone: '+36309999999' }).expect(200);
    await request(http).patch('/v1/me').set(e.e4!.auth).send({ phone: '+36308888888' }).expect(200); // pending: never shown

    // S1 (activity A1) two days ago; S2 (activity A2) nine days ago; S3 of A1, cancelled; S0 of A2 sixty days ago.
    const a1 = await makeSession(owner, club, { capacity: 10, title: 'Course A' });
    const s3 = await fx.makeSession(owner, club, { capacity: 10, title: 'Course A extra' });
    const a2 = await makeSession(owner, club, { capacity: 10, title: 'Course B' });
    const s0 = await makeSession(owner, club, { capacity: 10, title: 'Course B old' });
    const approve = async (who: Account, sessionId: string) => {
      const b = BookingView.parse((await book(who, sessionId).expect(201)).body);
      await request(http).post(`/v1/bookings/${b.id}/approve`).set(owner.auth).expect(200);
      return b.id;
    };
    const b1 = await approve(e.e1!, a1.sessionId);
    const b2 = await approve(e.e2!, a1.sessionId);
    const b3 = await approve(e.e3!, a1.sessionId);
    await book(e.e4!, a1.sessionId).expect(201); // stays pending
    const b5 = await approve(e.e5!, a1.sessionId);
    await request(http).post(`/v1/bookings/${b5}/cancel`).set(e.e5!.auth).send({}).expect(200);
    const b6 = BookingView.parse((await book(e.e6!, a1.sessionId).expect(201)).body).id;
    await request(http).post(`/v1/bookings/${b6}/reject`).set(owner.auth).send({ reason: 'Full' }).expect(200);
    await approve(e.e1!, a2.sessionId);
    await approve(e.e7!, a2.sessionId);
    await approve(e.e8!, a2.sessionId);
    await approve(e.e8!, s0.sessionId);
    const move = (sessionId: string, daysAgo: number) =>
      pool.query(`UPDATE activity_sessions SET starts_at = now() - $2::interval, ends_at = now() - $2::interval + interval '2 hours' WHERE id = $1`, [sessionId, `${daysAgo} days`]);
    await move(a1.sessionId, 2);
    await move(a2.sessionId, 9);
    await move(s0.sessionId, 60);
    await move(s3.sessionId, 3);
    await pool.query(`UPDATE activity_sessions SET status = 'cancelled' WHERE id = $1`, [s3.sessionId]);
    for (const [id, status] of [
      [b1, 'present'],
      [b2, 'absent'],
      [b3, 'excused'],
    ] as const) {
      await pool.query(`INSERT INTO attendance_records (booking_id, status, method) VALUES ($1, $2, 'manual')`, [id, status]);
    }
    await request(http).post(`/v1/bookings/${b1}/review`).set(e.e1!.auth).send({ rating: 4 }).expect(201);

    for (const who of [e.f1!, e.f2!, e.f3!]) await request(http).put(`/v1/clubs/${clubId}/follow`).set(who.auth).expect(200);
    await request(http).patch(`/v1/clubs/${clubId}/follow`).set(e.f3!.auth).send({ muted: true }).expect(200);
    await pool.query(`UPDATE club_follows SET created_at = now() - interval '5 days' WHERE user_id = $1`, [e.f1!.id]);
    await pool.query(`UPDATE club_settings SET membership_mode = 'open' WHERE club_id = $1`, [clubId]);
    await request(http).post(`/v1/clubs/${clubId}/membership-requests`).set(e.m1!.auth).expect(201);

    const today = (await pool.query<{ d: string }>(`SELECT to_char((now() AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD') AS d`)).rows[0]!.d;
    day = (offset: number) => new Date(Date.parse(`${today}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
    range = { from: day(-10), to: day(0) };
  });
  afterAll(async () => {
    await pool.query('TRUNCATE users, clubs, audit_logs CASCADE');
    await clearOutbox(pool);
    await app.close();
  });

  it('matches the seeded fixture exactly (overview, bookings, activities, participants, followers)', async () => {
    const overview = ClubOverview.parse((await get(owner, '/analytics/overview').expect(200)).body);
    expect(overview).toEqual({
      from: range.from,
      to: range.to,
      bookings: { requested: 10, approved: 8, rejected: 1, cancelledByExplorer: 1, cancelledByClub: 0, cancelledBySystem: 0, expired: 0 },
      sessions: { scheduled: 2, cancelled: 1, seats: 20, seatsFilled: 6, fillRate: 0.3 },
      attendance: { present: 1, absent: 1, excused: 1, rate: 0.5 },
      participants: { unique: 5, repeat: 1 },
      followers: { total: 3, newInRange: 3 },
      members: 1,
      reviews: { count: 1, average: 4 },
      campaignsSent: 0,
    });

    const bookings = BookingStats.parse((await get(owner, '/analytics/bookings').expect(200)).body);
    expect(bookings.days).toHaveLength(11);
    expect(bookings.days.at(-1)).toEqual({ date: day(0), requested: 10, approved: 8, rejected: 1, cancelledByExplorer: 1, cancelledByClub: 0, cancelledBySystem: 0, expired: 0 });
    expect(bookings.days.slice(0, -1).every((d) => d.requested === 0 && d.approved === 0)).toBe(true);

    const activities = ActivityStatsPage.parse((await get(owner, '/analytics/activities').expect(200)).body);
    const byTitle = Object.fromEntries(activities.data.map((a) => [a.title, a]));
    expect(byTitle['Course A']).toMatchObject({ sessions: 1, seats: 10, seatsFilled: 3, fillRate: 0.3, reviewCount: 1, averageRating: 4 });
    expect(byTitle['Course A extra']).toMatchObject({ sessions: 0, seats: 0, seatsFilled: 0, fillRate: null });
    expect(byTitle['Course B']).toMatchObject({ sessions: 1, seats: 10, seatsFilled: 3, fillRate: 0.3, reviewCount: 0, averageRating: null });
    expect(byTitle['Course B old']).toMatchObject({ sessions: 0, seatsFilled: 0 });

    const participants = ParticipantStats.parse((await get(owner, '/analytics/participants').expect(200)).body);
    expect(participants).toEqual({ from: range.from, to: range.to, unique: 5, repeat: 1, new: 4, returning: 1, attendance: { present: 1, absent: 1, excused: 1, rate: 0.5 } });
    expect(JSON.stringify(participants)).not.toMatch(/e[0-9]|@|\+36/); // counts only

    const followers = FollowerStats.parse((await get(owner, '/analytics/followers').expect(200)).body);
    expect(followers).toMatchObject({ total: 3, muted: 1, newInRange: 3 });
    expect(followers.days.find((d) => d.date === day(-5))!.newFollowers).toBe(1);
    expect(followers.days.find((d) => d.date === day(0))!.newFollowers).toBe(2);

    await get(owner, '/analytics/overview', { from: day(0), to: day(-1) }).expect(400);
    await get(owner, '/analytics/overview', { from: day(-400), to: day(0) }).expect(400);
  });

  it('exports bookings and participants with phone numbers only where BR-BKG-9 allows, and audits each file', async () => {
    const rows = await csv(analyst, '/exports/bookings.csv');
    expect(rows[0]).toEqual(['booking_id', 'status', 'session_starts_at', 'activity', 'explorer', 'requested_at', 'phone']);
    expect(rows).toHaveLength(1 + 9);
    const phones = rows.slice(1).filter((r) => r[6]);
    // Only e1's approved booking of S1 (ended 2 days ago) is inside the window; S2 ended 9 days ago.
    expect(phones.map((r) => [r[1], r[3], r[4], r[6]])).toEqual([['approved', 'Course A', 'e1', "'+36301234567"]]);
    expect(rows.slice(1).find((r) => r[4] === 'e7')![6]).toBe(''); // approved, but the window has closed
    expect(rows.slice(1).find((r) => r[4] === 'e4')).toMatchObject({ 1: 'pending', 6: '' });

    const noPhone = await csv(exporter, '/exports/bookings.csv');
    expect(noPhone[0]).not.toContain('phone');
    expect(noPhone.flat().join(' ')).not.toContain('36301234567');

    const participants = await csv(analyst, '/exports/participants.csv');
    expect(participants[0]).toEqual(['session_starts_at', 'activity', 'explorer', 'attendance', 'phone']);
    expect(participants.slice(1).map((r) => r[2]).sort()).toEqual(['e1', 'e1', 'e2', 'e3', 'e7', 'e8']);
    expect(participants.slice(1).find((r) => r[2] === 'e2')![3]).toBe('absent');
    expect(JSON.stringify(participants)).not.toContain('@example.com'); // never emails

    const audits = await auditRows('export.bookings');
    expect(audits.map((a) => a.metadata)).toEqual([
      { from: range.from, to: range.to, rowCount: 9, phoneColumn: true },
      { from: range.from, to: range.to, rowCount: 9, phoneColumn: false },
    ]);
    expect((await auditRows('export.participants'))[0]!.metadata).toMatchObject({ rowCount: 6, phoneColumn: true });
  });

  it('neutralizes formulas and quotes awkward names; anonymized people show as "Deleted user" without a phone', async () => {
    const tricky: Record<string, string> = {
      e2: '=HYPERLINK("http://evil.example","click")',
      e3: '+cmd',
      e5: '-1+1',
      e6: '@SUM(A1)',
      e7: 'Tab\tand, comma',
      e8: 'Quote "and"\r\nnewline',
    };
    for (const [key, name] of Object.entries(tricky)) await pool.query('UPDATE user_profiles SET display_name = $1 WHERE user_id = $2', [name, e[key]!.id]);
    const rows = await csv(analyst, '/exports/bookings.csv');
    const names = new Set(rows.slice(1).map((r) => r[4]));
    expect(names).toContain(`'=HYPERLINK("http://evil.example","click")`);
    expect(names).toContain("'+cmd");
    expect(names).toContain("'-1+1");
    expect(names).toContain("'@SUM(A1)");
    expect(names).toContain('Tab\tand, comma');
    expect(names).toContain('Quote "and"\r\nnewline');
    for (const r of rows) expect(r).toHaveLength(7);

    await request(http).post('/v1/me/deletion').set(e.e1!.auth).send({ password: PASSWORD }).expect(200);
    await pool.query(`UPDATE users SET deletion_requested_at = now() - interval '30 days' WHERE id = $1`, [e.e1!.id]);
    await app.get(AccountsService).anonymizeDueAccounts();
    const after = await csv(analyst, '/exports/bookings.csv');
    const deleted = after.slice(1).filter((r) => r[4] === 'Deleted user');
    expect(deleted.length).toBeGreaterThan(0);
    expect(deleted.every((r) => r[6] === '')).toBe(true);
  });

  it('exports exactly the followers the staff member can see, with public fields only', async () => {
    await request(http).put(`/v1/users/${e.f1!.id}/block`).set(analyst.auth).expect(204);
    const rows = await csv(analyst, '/exports/followers.csv', {});
    expect(rows[0]).toEqual(['display_name', 'username', 'followed_at']);
    const listed = PersonPage.parse((await request(http).get(`/v1/clubs/${clubId}/followers`).query({ limit: '100' }).set(analyst.auth).expect(200)).body);
    expect(rows.slice(1).map((r) => r[0]).sort()).toEqual(listed.data.map((p) => p.displayName).sort());
    expect(rows.slice(1).map((r) => r[0])).not.toContain('f1');
    expect((await csv(owner, '/exports/followers.csv', {})).length).toBe(1 + 3);
    expect((await auditRows('export.followers')).map((a) => a.metadata.rowCount)).toEqual([2, 3]);
  });

  it('needs the permission, a club staff role and an active subscription (Q-07)', async () => {
    const [explorer, otherOwner] = [await signUp('explorer', 'Ex'), await signUp('club', 'Other')];
    await makeClub(otherOwner);
    await get(exporter, '/analytics/overview').expect(403); // no analytics.view
    await get(explorer, '/analytics/overview').expect(403);
    await get(otherOwner, '/analytics/overview').expect(403);
    await get(otherOwner, '/exports/bookings.csv').expect(403);
    await request(http).get('/v1/clubs/6f1c2b0a-3d4e-4f5a-8b6c-7d8e9f0a1b01/analytics/overview').query(range).set(owner.auth).expect(404);
    await pool.query(`UPDATE club_subscriptions SET status = 'past_due' WHERE club_id = $1`, [clubId]);
    expect(problem(await get(owner, '/analytics/overview').expect(422)).code).toBe('SUBSCRIPTION_REQUIRED');
    const before = (await auditRows('export.followers')).length;
    expect(problem(await get(owner, '/exports/followers.csv', {}).expect(422)).code).toBe('SUBSCRIPTION_REQUIRED');
    expect((await auditRows('export.followers')).length).toBe(before); // a refused export leaves no record
    await pool.query(`UPDATE club_subscriptions SET status = 'active' WHERE club_id = $1`, [clubId]);

    // Q-59: a suspended club keeps access to its own figures and files.
    await pool.query(`UPDATE clubs SET status = 'suspended' WHERE id = $1`, [clubId]);
    await get(owner, '/analytics/overview').expect(200);
    await get(owner, '/exports/followers.csv', {}).expect(200);
    await pool.query(`UPDATE clubs SET status = 'active' WHERE id = $1`, [clubId]);
  });
});

import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { InMemoryMailTransport } from '@nestjs/mail';
import { AdminDashboard, BookingView, ClubReviewPage, NotificationPage, ProblemDetails, ReportReceipt, ReviewPage, ReviewView } from '@hobbi/validation';
import type { Pool } from 'pg';
import request from 'supertest';
import { PG_POOL } from '../src/database/database.module.js';
import { MailTransportHolder } from '../src/infrastructure/mail/mail.module.js';
import { AccountsService } from '../src/modules/accounts/accounts.service.js';
import { type Account, bookingFixtures, PASSWORD } from './support/booking-fixtures.js';
import { clearOutbox } from './support/test-database.js';
import { createTestApp } from './support/test-app.js';

const problem = (res: request.Response) => ProblemDetails.parse(res.body);

describe('Reviews (M10)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<NestExpressApplication['getHttpServer']>;
  let pool: Pool;
  let mail: InMemoryMailTransport;
  const fx = bookingFixtures(() => ({ http, pool, mail }));
  const { signUp, makeClub, makeSession, addManager, book } = fx;

  const review = (who: Account, bookingId: string, body: Record<string, unknown> = { rating: 5, body: 'Great!' }) =>
    request(http).post(`/v1/bookings/${bookingId}/review`).set(who.auth).send(body);
  const clubReviews = async (clubId: string, auth?: Record<string, string>, query: Record<string, string> = {}) =>
    ClubReviewPage.parse((await (auth ? request(http).get(`/v1/clubs/${clubId}/reviews`).query(query).set(auth) : request(http).get(`/v1/clubs/${clubId}/reviews`).query(query)).expect(200)).body);
  const reply = (who: Account, reviewId: string, body = 'Thanks!') => request(http).put(`/v1/reviews/${reviewId}/reply`).set(who.auth).send({ body });

  /** A club with one session (capacity 20) that a test can move into the past. */
  const setup = async () => {
    const owner = await signUp('club', 'Owner');
    const club = await makeClub(owner);
    const { sessionId, activityId } = await makeSession(owner, club, { capacity: 20 });
    return { owner, club, sessionId, activityId };
  };
  /** Books, optionally approves, and returns the booking id. */
  const booking = async (owner: Account, explorer: Account, sessionId: string, approve = true) => {
    const created = BookingView.parse((await book(explorer, sessionId).expect(201)).body);
    if (approve) await request(http).post(`/v1/bookings/${created.id}/approve`).set(owner.auth).expect(200);
    return created.id;
  };
  const endSession = (sessionId: string) =>
    pool.query(`UPDATE activity_sessions SET starts_at = now() - interval '3 hours', ends_at = now() - interval '1 hour' WHERE id = $1`, [sessionId]);
  const attendance = (bookingId: string, status: 'present' | 'absent' | 'excused') =>
    pool.query(`INSERT INTO attendance_records (booking_id, status, method) VALUES ($1, $2, 'manual')`, [bookingId, status]);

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

  it('allows one review per approved, ended booking not marked absent (BR-REV-1)', async () => {
    const { owner, sessionId } = await setup();
    const [early, pending, rejected, cancelled, absent, present, excused, unmarked, stranger] = await Promise.all(
      ['Early', 'Pending', 'Rejected', 'Cancelled', 'Absent', 'Present', 'Excused', 'Unmarked', 'Stranger'].map((n) => signUp('explorer', n)),
    );
    const earlyId = await booking(owner, early, sessionId);
    expect(problem(await review(early, earlyId).expect(422)).code).toBe('REVIEW_NOT_ALLOWED'); // not ended yet

    const pendingId = await booking(owner, pending, sessionId, false);
    const rejectedId = await booking(owner, rejected, sessionId, false);
    await request(http).post(`/v1/bookings/${rejectedId}/reject`).set(owner.auth).send({ reason: 'Full' }).expect(200);
    const cancelledId = await booking(owner, cancelled, sessionId);
    await request(http).post(`/v1/bookings/${cancelledId}/cancel`).set(cancelled.auth).send({}).expect(200);
    const ids = {
      absent: await booking(owner, absent, sessionId),
      present: await booking(owner, present, sessionId),
      excused: await booking(owner, excused, sessionId),
      unmarked: await booking(owner, unmarked, sessionId),
    };
    await endSession(sessionId);
    await attendance(ids.absent, 'absent');
    await attendance(ids.present, 'present');
    await attendance(ids.excused, 'excused');

    for (const [who, id] of [
      [pending, pendingId],
      [rejected, rejectedId],
      [cancelled, cancelledId],
      [absent, ids.absent],
    ] as const) {
      expect(problem(await review(who, id).expect(422)).code).toBe('REVIEW_NOT_ALLOWED');
    }
    await review(stranger, ids.present).expect(404); // not your booking
    await review(present, randomUUID()).expect(404);
    for (const body of [{ rating: 0 }, { rating: 6 }, { rating: 3, body: 'x'.repeat(2001) }, { rating: 2.5 }]) await review(present, ids.present, body).expect(400);

    const created = ReviewView.parse((await review(present, ids.present, { rating: 4, body: 'Good fun' }).expect(201)).body);
    expect(created).toMatchObject({ rating: 4, body: 'Good fun', status: 'active', author: { id: present.id }, reply: null });
    expect(problem(await review(present, ids.present).expect(409)).code).toBe('REVIEW_EXISTS');
    // A suspended club takes no new reviews (Q-51).
    const clubId = (await pool.query<{ club_id: string }>('SELECT a.club_id FROM activity_sessions s JOIN activities a ON a.id = s.activity_id WHERE s.id = $1', [sessionId])).rows[0]!.club_id;
    await pool.query(`UPDATE clubs SET status = 'suspended' WHERE id = $1`, [clubId]);
    await review(excused, ids.excused, { rating: 3 }).expect(404);
    await pool.query(`UPDATE clubs SET status = 'active' WHERE id = $1`, [clubId]);
    await review(excused, ids.excused, { rating: 3 }).expect(201);
    const raced = await Promise.all([1, 2].map(() => review(unmarked, ids.unmarked, { rating: 5 })));
    expect(raced.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 409]);
    await review(owner, ids.present).expect(403); // club accounts do not review
  });

  it('lists reviews with a summary that ignores suspended authors and removed reviews, and is the same for everyone (Q-49, Q-50)', async () => {
    const { owner, club, sessionId } = await setup();
    const people = await Promise.all(['A', 'B', 'C', 'D'].map((n) => signUp('explorer', n)));
    const bookings = [];
    for (const person of people) bookings.push(await booking(owner, person, sessionId));
    await endSession(sessionId);
    const ratings = [5, 4, 2, 5];
    const made: ReviewView[] = [];
    for (const [i, person] of people.entries()) made.push(ReviewView.parse((await review(person, bookings[i]!, { rating: ratings[i] }).expect(201)).body));

    let page = await clubReviews(club.clubId);
    expect(page.summary).toEqual({ average: 4, count: 4, distribution: { 1: 0, 2: 1, 3: 0, 4: 1, 5: 2 } });
    expect(page.data.map((r) => r.id)).toEqual([...made].reverse().map((r) => r.id));

    // Paging without repeats.
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const next: ClubReviewPage = await clubReviews(club.clubId, undefined, { limit: '1', ...(cursor ? { cursor } : {}) });
      seen.push(...next.data.map((r) => r.id));
      cursor = next.page.nextCursor;
    } while (cursor);
    expect(new Set(seen).size).toBe(4);

    // A block hides the review from the viewer's list, but not from the summary.
    const viewer = await signUp('explorer', 'Viewer');
    await request(http).put(`/v1/users/${people[2]!.id}/block`).set(viewer.auth).expect(204);
    const forViewer = await clubReviews(club.clubId, viewer.auth);
    expect(forViewer.data.map((r) => r.author?.id)).not.toContain(people[2]!.id);
    expect(forViewer.summary).toEqual(page.summary);

    // A suspended author's review leaves the list and the summary, and comes back.
    await pool.query(`UPDATE users SET status = 'suspended' WHERE id = $1`, [people[1]!.id]);
    page = await clubReviews(club.clubId);
    expect(page.summary).toMatchObject({ count: 3, average: 4 });
    expect(page.data.map((r) => r.id)).not.toContain(made[1]!.id);
    await pool.query(`UPDATE users SET status = 'active' WHERE id = $1`, [people[1]!.id]);
    expect((await clubReviews(club.clubId)).summary.count).toBe(4);

    // An anonymized author shows as "Deleted user" (author null) and still counts.
    await request(http).post('/v1/me/deletion').set(people[0]!.auth).send({ password: PASSWORD }).expect(200);
    await pool.query(`UPDATE users SET deletion_requested_at = now() - interval '30 days' WHERE id = $1`, [people[0]!.id]);
    await app.get(AccountsService).anonymizeDueAccounts();
    page = await clubReviews(club.clubId);
    expect(page.summary.count).toBe(4);
    expect(page.data.find((r) => r.id === made[0]!.id)!.author).toBeNull();

    // Removal by the admins (reports always go to them): out of the list and the summary.
    const staffReport = ReportReceipt.parse((await request(http).post('/v1/reports').set(owner.auth).send({ targetType: 'review', targetId: made[2]!.id, reason: 'spam' }).expect(201)).body);
    expect(staffReport).toMatchObject({ status: 'escalated' }); // even when the club's own staff report it
    expect(problem(await request(http).post('/v1/reports').set(people[3]!.auth).send({ targetType: 'review', targetId: made[3]!.id, reason: 'spam' }).expect(422)).code).toBe('CANNOT_REPORT_SELF');
    const admin = await signUp('explorer', 'Admin');
    await pool.query(`UPDATE users SET account_type = 'admin' WHERE id = $1`, [admin.id]);
    await request(http).post(`/v1/admin/reports/${staffReport.id}/remove-content`).set(admin.auth).send({ reason: 'Fake review.' }).expect(200);
    page = await clubReviews(club.clubId);
    expect(page.summary).toMatchObject({ count: 3, distribution: { 2: 0 } });
    const mine = ReviewPage.parse((await request(http).get('/v1/me/reviews').set(people[2]!.auth).expect(200)).body);
    expect(mine.data[0]).toMatchObject({ id: made[2]!.id, status: 'removed', body: null });
    const dashboard = AdminDashboard.parse((await request(http).get('/v1/admin/dashboard').set(admin.auth).expect(200)).body);
    expect(dashboard.totals.activeReviews).toBeGreaterThanOrEqual(3);

    await pool.query(`UPDATE clubs SET status = 'suspended' WHERE id = $1`, [club.clubId]);
    await request(http).get(`/v1/clubs/${club.clubId}/reviews`).expect(404);
    await pool.query(`UPDATE clubs SET status = 'active' WHERE id = $1`, [club.clubId]);
  });

  it('lets moderators of the reviewed club reply once and edit, notifying the reviewer once (BR-REV-2)', async () => {
    const { owner, club, sessionId } = await setup();
    const [mod, noPerm, otherOwner, ann] = [await signUp('club', 'Mod'), await signUp('club', 'NoPerm'), await signUp('club', 'Other'), await signUp('explorer', 'Ann')];
    await addManager(owner, club.clubId, mod, ['community.moderate']);
    await addManager(owner, club.clubId, noPerm, ['bookings.manage']);
    await makeClub(otherOwner);
    const bookingId = await booking(owner, ann, sessionId);
    await endSession(sessionId);
    const made = ReviewView.parse((await review(ann, bookingId, { rating: 3, body: 'OK' }).expect(201)).body);
    await request(http).put(`/v1/users/${owner.id}/block`).set(ann.auth).expect(204); // Q-34: the club still replies
    // Q-49 with Q-45: the club's moderators still see the review in their list, blocks or not.
    expect((await clubReviews(club.clubId, owner.auth)).data.map((r) => r.id)).toContain(made.id);

    await reply(noPerm, made.id).expect(403);
    await reply(otherOwner, made.id).expect(403);
    await reply(ann, made.id).expect(403);
    await reply(mod, randomUUID()).expect(404);
    const first = ReviewView.parse((await reply(mod, made.id, 'Thanks for coming').expect(200)).body);
    expect(first.reply).toMatchObject({ body: 'Thanks for coming', editedAt: null });
    expect(JSON.stringify(first)).not.toContain(mod.id);
    const edited = ReviewView.parse((await reply(owner, made.id, 'Thanks, see you soon').expect(200)).body);
    expect(edited.reply).toMatchObject({ body: 'Thanks, see you soon', editedAt: expect.any(String) });
    const notes = NotificationPage.parse((await request(http).get('/v1/notifications').query({ limit: '100' }).set(ann.auth).expect(200)).body).data.filter((n) => n.type === 'review.replied');
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ data: { reviewId: made.id, clubId: club.clubId } });

    // An anonymized author gets no notification for a reply.
    const leaver = await signUp('explorer', 'Leaver');
    const { sessionId: second } = await makeSession(owner, club, { capacity: 5 });
    const leaverBooking = await booking(owner, leaver, second);
    await endSession(second);
    const leaverReview = ReviewView.parse((await review(leaver, leaverBooking, { rating: 2 }).expect(201)).body);
    await request(http).post('/v1/me/deletion').set(leaver.auth).send({ password: PASSWORD }).expect(200);
    await pool.query(`UPDATE users SET deletion_requested_at = now() - interval '30 days' WHERE id = $1`, [leaver.id]);
    await app.get(AccountsService).anonymizeDueAccounts();
    await reply(owner, leaverReview.id).expect(200);
    expect((await pool.query(`SELECT count(*)::int AS n FROM notifications WHERE recipient_user_id = $1`, [leaver.id])).rows[0]).toEqual({ n: 0 });

    await pool.query(`UPDATE clubs SET status = 'suspended' WHERE id = $1`, [club.clubId]);
    expect(problem(await reply(owner, made.id).expect(422)).code).toBe('REVIEW_NOT_ALLOWED');
    await pool.query(`UPDATE clubs SET status = 'active' WHERE id = $1`, [club.clubId]);
  });
});

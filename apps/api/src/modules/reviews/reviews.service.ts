import { Inject, Injectable } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import type { ClubReviewPage, CreateReviewRequest, PageQuery, RatingSummary, ReviewPage, ReviewView } from '@hobbi/validation';
import { ProblemException } from '../../common/http/problem.exception.js';
import { Cursors } from '../../common/pagination/cursor.js';
import { DRIZZLE, type Database } from '../../database/database.module.js';
import { isUniqueViolation } from '../../database/errors.js';
import type { Principal } from '../auth/principal.js';
import { ClubAccess } from '../clubs/club-access.service.js';
import { PostsService } from '../community/posts.service.js';
import { isModerator } from '../community/visibility.js';
import { NotificationsService } from '../notifications/notifications.service.js';

const ms = (column: string) => sql.raw(`(extract(epoch FROM ${column}) * 1000)::float8`);
const iso = (value: number | null) => (value === null ? null : new Date(value).toISOString());

/** Reviews others see: active, and not by a suspended author (BR-REV-3, BR-ACC-7). Anonymized authors stay (Q-09). */
const SHOWN = sql`r.status = 'active' AND EXISTS (SELECT 1 FROM users ra WHERE ra.id = r.author_user_id AND ra.status <> 'suspended')`;

interface ReviewRow extends Record<string, unknown> {
  id: string;
  club_id: string;
  activity_id: string;
  activity_title: string;
  session_ms: number;
  author_user_id: string;
  author_status: string;
  rating: number;
  body: string | null;
  status: ReviewView['status'];
  reply_body: string | null;
  reply_ms: number | null;
  reply_edited_ms: number | null;
  created_ms: number;
  at: string;
}

const COLUMNS = sql`r.id, r.club_id, r.activity_id, a.title AS activity_title, ${ms('s.starts_at')} AS session_ms,
  r.author_user_id, au.status AS author_status, r.rating, r.body, r.status,
  rr.body AS reply_body, ${ms('rr.created_at')} AS reply_ms, ${ms('rr.edited_at')} AS reply_edited_ms,
  ${ms('r.created_at')} AS created_ms, r.created_at::text AS at`;
const FROM = sql`reviews r
  JOIN bookings b ON b.id = r.booking_id
  JOIN activity_sessions s ON s.id = b.session_id
  JOIN activities a ON a.id = r.activity_id
  JOIN users au ON au.id = r.author_user_id
  LEFT JOIN review_replies rr ON rr.review_id = r.id`;

/** Reviews (BR-REV-1..3, Q-14, Q-49..52). */
@Injectable()
export class ReviewsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly cursors: Cursors,
    private readonly clubAccess: ClubAccess,
    private readonly posts: PostsService,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * BR-REV-1: the reviewer's own approved booking, for a session that has ended and was not
   * cancelled, without attendance recorded as `absent`; one review per booking, final once posted
   * (Q-14). The club must not be suspended (Q-51).
   */
  async create(user: Principal, bookingId: string, input: CreateReviewRequest): Promise<ReviewView> {
    const id = await this.db
      .transaction(async (tx) => {
        const { rows } = await tx.execute<{
          club_id: string;
          activity_id: string;
          status: string;
          ended: boolean;
          absent: boolean;
          club_active: boolean;
        }>(sql`
          SELECT a.club_id, a.id AS activity_id, b.status, (s.ends_at <= now() AND s.status <> 'cancelled') AS ended,
                 EXISTS (SELECT 1 FROM attendance_records ar WHERE ar.booking_id = b.id AND ar.status = 'absent') AS absent,
                 EXISTS (SELECT 1 FROM clubs k WHERE k.id = a.club_id AND k.status = 'active' AND k.deleted_at IS NULL) AS club_active
          FROM bookings b JOIN activity_sessions s ON s.id = b.session_id JOIN activities a ON a.id = s.activity_id
          WHERE b.id = ${bookingId}::uuid AND b.explorer_id = ${user.id}::uuid
          FOR UPDATE OF b`);
        const booking = rows[0];
        if (!booking || !booking.club_active) throw ProblemException.notFound('No such booking.');
        const refuse = (detail: string) => ProblemException.businessRule('REVIEW_NOT_ALLOWED', 'This booking cannot be reviewed', detail);
        if (booking.status !== 'approved') throw refuse('Only approved bookings can be reviewed (BR-REV-1).');
        if (!booking.ended) throw refuse('Reviews open once the session has ended.');
        if (booking.absent) throw refuse('The club recorded you as absent from this session.');
        const { rows: created } = await tx.execute<{ id: string }>(sql`
          INSERT INTO reviews (booking_id, club_id, activity_id, author_user_id, rating, body)
          VALUES (${bookingId}::uuid, ${booking.club_id}::uuid, ${booking.activity_id}::uuid, ${user.id}::uuid, ${input.rating}, ${input.body || null})
          RETURNING id`);
        return created[0]!.id;
      })
      .catch((error: unknown) => {
        if (isUniqueViolation(error, 'reviews_booking_uq')) throw ProblemException.conflict('REVIEW_EXISTS', 'Already reviewed', 'Each booking can be reviewed once.');
        throw error;
      });
    return (await this.views(sql`r.id = ${id}::uuid`, 1, true))[0]!;
  }

  /** Your own reviews, newest first, removed ones included with their text withheld (Q-52). */
  async mine(user: Principal, query: PageQuery): Promise<ReviewPage> {
    const scope = { mine: user.id };
    const conditions: SQL[] = [sql`r.author_user_id = ${user.id}::uuid`];
    if (query.cursor) {
      const after = this.cursors.decode<{ at: string; id: string }>(query.cursor, scope);
      conditions.push(sql`(r.created_at, r.id) < (${after.at}::timestamptz, ${after.id}::uuid)`);
    }
    const rows = await this.rows(sql.join(conditions, sql` AND `), query.limit + 1);
    return this.paged(rows, query, scope, true);
  }

  /**
   * A club's active reviews, newest first, with the rating summary. The summary is the same for
   * everyone; signed-in viewers do not see reviews by someone in a block with them (Q-49).
   */
  async forClub(viewer: Principal | null, clubId: string, query: PageQuery): Promise<ClubReviewPage> {
    await this.clubAccess.require(viewer, clubId, 'public');
    const scope = { club: clubId, viewer: viewer?.id ?? null };
    const conditions: SQL[] = [sql`r.club_id = ${clubId}::uuid`, SHOWN];
    if (viewer) {
      // Q-49 with Q-45: the club's moderators see every review of their club, so they can always reply.
      conditions.push(sql`(${isModerator(sql`${clubId}::uuid`, viewer.id)} OR NOT EXISTS (SELECT 1 FROM user_blocks vb
        WHERE (vb.blocker_id = ${viewer.id}::uuid AND vb.blocked_id = r.author_user_id) OR (vb.blocker_id = r.author_user_id AND vb.blocked_id = ${viewer.id}::uuid)))`);
    }
    if (query.cursor) {
      const after = this.cursors.decode<{ at: string; id: string }>(query.cursor, scope);
      conditions.push(sql`(r.created_at, r.id) < (${after.at}::timestamptz, ${after.id}::uuid)`);
    }
    const [rows, summary] = await Promise.all([this.rows(sql.join(conditions, sql` AND `), query.limit + 1), this.summary(clubId)]);
    return { ...(await this.paged(rows, query, scope, false)), summary };
  }

  async summary(clubId: string): Promise<RatingSummary> {
    const { rows } = await this.db.execute<{ rating: number; n: number }>(sql`
      SELECT r.rating, count(*)::int AS n FROM reviews r WHERE r.club_id = ${clubId}::uuid AND ${SHOWN} GROUP BY r.rating`);
    const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } as RatingSummary['distribution'];
    let count = 0;
    let total = 0;
    for (const r of rows) {
      distribution[r.rating as 1 | 2 | 3 | 4 | 5] = r.n;
      count += r.n;
      total += r.rating * r.n;
    }
    return { average: count ? Math.round((total / count) * 10) / 10 : null, count, distribution };
  }

  /**
   * BR-REV-2: one reply per review, editable, by staff with `community.moderate` of the reviewed
   * club, whatever the blocks (Q-45 logic). The author is notified of the first reply only.
   */
  async upsertReply(user: Principal, reviewId: string, body: string): Promise<ReviewView> {
    await this.db.transaction(async (tx) => {
      const { rows } = await tx.execute<{ club_id: string; author_user_id: string; status: string; club_name: string; author_deleted: boolean }>(sql`
        SELECT r.club_id, r.author_user_id, r.status, k.name AS club_name,
               EXISTS (SELECT 1 FROM users ra WHERE ra.id = r.author_user_id AND ra.status = 'deleted') AS author_deleted
        FROM reviews r JOIN clubs k ON k.id = r.club_id
        WHERE r.id = ${reviewId}::uuid FOR UPDATE OF r`);
      const review = rows[0];
      if (!review || review.status === 'removed') throw ProblemException.notFound('No such review.');
      const { club } = await this.clubAccess.require(user, review.club_id, 'community.moderate');
      if (club.status !== 'active') throw ProblemException.businessRule('REVIEW_NOT_ALLOWED', 'Club suspended', 'A suspended club cannot reply to reviews (Q-51).');
      const { rows: written } = await tx.execute<{ created: boolean }>(sql`
        INSERT INTO review_replies (review_id, club_id, author_user_id, body)
        VALUES (${reviewId}::uuid, ${review.club_id}::uuid, ${user.id}::uuid, ${body})
        ON CONFLICT (review_id) DO UPDATE SET body = excluded.body, author_user_id = excluded.author_user_id, edited_at = now()
        RETURNING (xmax = 0) AS created`);
      // Anonymized authors get nothing: their notifications were deleted with their data.
      if (written[0]?.created && !review.author_deleted) {
        await this.notifications.toUsers(
          tx,
          [review.author_user_id],
          { type: 'review.replied', title: review.club_name, body: 'The club replied to your review', data: { reviewId, clubId: review.club_id } },
          user.id,
        );
      }
    });
    return (await this.views(sql`r.id = ${reviewId}::uuid`, 1, false))[0]!;
  }

  // ---------------------------------------------------------------- helpers

  private async rows(where: SQL, limit: number): Promise<ReviewRow[]> {
    const { rows } = await this.db.execute<ReviewRow>(sql`
      SELECT ${COLUMNS} FROM ${FROM} WHERE ${where} ORDER BY r.created_at DESC, r.id DESC LIMIT ${limit}`);
    return rows;
  }

  private async views(where: SQL, limit: number, own: boolean): Promise<ReviewView[]> {
    return this.toViews(await this.rows(where, limit), own);
  }

  private async paged(rows: ReviewRow[], query: PageQuery, scope: Record<string, unknown>, own: boolean): Promise<ReviewPage> {
    const hasMore = rows.length > query.limit;
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      data: await this.toViews(page, own),
      page: { hasMore, nextCursor: hasMore && last ? this.cursors.encode({ at: last.at, id: last.id }, scope) : null },
    };
  }

  private async toViews(rows: ReviewRow[], own: boolean): Promise<ReviewView[]> {
    // Avatars only for the rows that are shown, and never for anonymized authors.
    const people = await this.posts.people(rows.filter((r) => r.author_status !== 'deleted').map((r) => r.author_user_id));
    const clubs = await this.posts.clubs(rows.map((r) => r.club_id));
    return rows.map((r) => ({
      id: r.id,
      club: clubs.get(r.club_id)!,
      activity: { id: r.activity_id, title: r.activity_title },
      sessionStartsAt: new Date(r.session_ms).toISOString(),
      author: r.author_status === 'deleted' ? null : (people.get(r.author_user_id) ?? null),
      rating: r.rating,
      body: own && r.status === 'removed' ? null : r.body,
      status: r.status,
      reply: r.reply_body === null ? null : { body: r.reply_body, createdAt: new Date(r.reply_ms!).toISOString(), editedAt: iso(r.reply_edited_ms) },
      createdAt: new Date(r.created_ms).toISOString(),
    }));
  }
}

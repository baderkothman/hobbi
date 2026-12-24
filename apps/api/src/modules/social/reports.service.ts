import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { CreateReportRequest, ReportReceipt } from '@hobbi/validation';
import { ProblemException } from '../../common/http/problem.exception.js';
import { DRIZZLE, type Database } from '../../database/database.module.js';
import { isUniqueViolation } from '../../database/errors.js';
import { reports } from '../../database/schema/index.js';
import type { Principal } from '../auth/principal.js';
import { MediaService } from '../media/media.service.js';
import { MessagingService } from '../messaging/messaging.service.js';
import { visibleComment, visiblePost, visibleStory } from '../community/visibility.js';

/**
 * Reports (BR-SAF-2..4). The target must exist and be one the reporter could see, **blocks
 * aside**: blocking someone and then reporting them is the normal sequence for a victim.
 *
 * Reports about users, clubs, activities and media are outside any club community, so they go
 * straight to the admins (`escalated`, per the report state machine) with no `club_id`: a club never
 * sees reports about itself, its activities or its media (BR-SAF-4). Posts and comments inside a
 * club community (M9) go to that community's moderators as `open` (Q-40); stories and personal
 * content go to the admins. Messages (M8) are private, so they go to the admins too, and so do
 * reviews (M10): a club never judges reviews of itself.
 */
@Injectable()
export class ReportsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly media: MediaService,
    private readonly messaging: MessagingService,
  ) {}

  async create(reporter: Principal, input: CreateReportRequest): Promise<ReportReceipt> {
    if (input.targetType === 'user' && input.targetId === reporter.id) {
      throw ProblemException.businessRule('CANNOT_REPORT_SELF', 'You cannot report yourself');
    }
    const community = await this.communityTarget(reporter, input.targetType, input.targetId);
    if (community === null && !(await this.targetExists(reporter, input.targetType, input.targetId))) throw ProblemException.notFound('Nothing to report here.');
    try {
      const [row] = await this.db
        .insert(reports)
        .values({
          reporterUserId: reporter.id,
          targetType: input.targetType,
          targetId: input.targetId,
          reason: input.reason,
          details: input.details ?? null,
          // Q-40: content inside a club community goes to its moderators first; the rest to the admins.
          clubId: community?.clubId ?? null,
          status: community?.clubId ? 'open' : 'escalated',
        })
        .returning();
      return {
        id: row!.id,
        targetType: row!.targetType,
        targetId: row!.targetId,
        reason: row!.reason,
        status: row!.status,
        createdAt: row!.createdAt.toISOString(),
      };
    } catch (error) {
      if (isUniqueViolation(error, 'reports_one_open_uq')) {
        throw ProblemException.conflict('ALREADY_REPORTED', 'Already reported', 'Your earlier report on this is still being reviewed.');
      }
      throw error;
    }
  }

  /**
   * Posts, comments and stories (M9): `null` for other types. The target must exist, not be
   * removed, and be visible to the reporter, blocks aside (a victim blocks, then reports).
   * `clubId` is the community whose moderators handle it, unless the club itself wrote it.
   */
  private async communityTarget(reporter: Principal, type: CreateReportRequest['targetType'], id: string): Promise<{ clubId: string | null } | null> {
    if (type !== 'post' && type !== 'comment' && type !== 'story') return null;
    const blockedWith = (author: ReturnType<typeof sql>) => sql`EXISTS (SELECT 1 FROM user_blocks b
      WHERE (b.blocker_id = ${reporter.id}::uuid AND b.blocked_id = ${author}) OR (b.blocker_id = ${author} AND b.blocked_id = ${reporter.id}::uuid))`;
    const query =
      type === 'post'
        ? sql`SELECT p.author_user_id AS author, p.acting_club_id AS acting, p.community_club_id AS community FROM posts p
              WHERE p.id = ${id}::uuid AND p.status <> 'removed' AND (${visiblePost('p', reporter.id)} OR (p.acting_club_id IS NULL AND ${blockedWith(sql`p.author_user_id`)}))`
        : type === 'comment'
          ? sql`SELECT c.author_user_id AS author, c.acting_club_id AS acting, p.community_club_id AS community FROM post_comments c JOIN posts p ON p.id = c.post_id
                WHERE c.id = ${id}::uuid AND c.status <> 'removed' AND (${visibleComment('c', 'p', reporter.id)} OR (c.acting_club_id IS NULL AND ${blockedWith(sql`c.author_user_id`)}))`
          : sql`SELECT s.author_user_id AS author, s.acting_club_id AS acting, NULL::uuid AS community FROM stories s
                WHERE s.id = ${id}::uuid AND s.status <> 'removed' AND s.expires_at > now()
                  AND (${visibleStory('s', reporter.id)} OR (s.acting_club_id IS NULL AND ${blockedWith(sql`s.author_user_id`)}))`;
    const { rows } = await this.db.execute<{ author: string; acting: string | null; community: string | null }>(query);
    const target = rows[0];
    if (!target) throw ProblemException.notFound('Nothing to report here.');
    if (target.author === reporter.id && !target.acting) throw ProblemException.businessRule('CANNOT_REPORT_SELF', 'You cannot report your own content');
    // Content written as the community's own club goes to the admins: a club never judges itself.
    return { clubId: target.community && target.acting !== target.community ? target.community : null };
  }

  private async targetExists(reporter: Principal, type: CreateReportRequest['targetType'], id: string): Promise<boolean> {
    const one = async (query: ReturnType<typeof sql>) => (await this.db.execute(query)).rows.length > 0;
    switch (type) {
      case 'user':
        return one(sql`SELECT 1 FROM users WHERE id = ${id}::uuid AND status <> 'deleted'`);
      case 'club':
        return one(sql`SELECT 1 FROM clubs WHERE id = ${id}::uuid AND deleted_at IS NULL AND status = 'active'`);
      case 'activity':
        return one(sql`
          SELECT 1 FROM activities a JOIN clubs c ON c.id = a.club_id
          WHERE a.id = ${id}::uuid AND a.status = 'published' AND c.status = 'active' AND c.deleted_at IS NULL`);
      case 'media':
        return this.media.reportable(id, reporter);
      case 'message': {
        const verdict = await this.messaging.reportable(id, reporter);
        if (verdict === 'own') throw ProblemException.businessRule('CANNOT_REPORT_SELF', 'You cannot report your own message');
        return verdict === 'reportable';
      }
      case 'review': {
        // Q-49: always the admins' (a club never judges reviews of itself). Visible to the reporter, blocks aside.
        const { rows } = await this.db.execute<{ author_user_id: string }>(sql`
          SELECT r.author_user_id FROM reviews r JOIN clubs k ON k.id = r.club_id AND k.status = 'active' AND k.deleted_at IS NULL
          WHERE r.id = ${id}::uuid AND r.status = 'active'
            AND EXISTS (SELECT 1 FROM users ra WHERE ra.id = r.author_user_id AND ra.status <> 'suspended')`);
        if (!rows[0]) return false;
        if (rows[0].author_user_id === reporter.id) throw ProblemException.businessRule('CANNOT_REPORT_SELF', 'You cannot report your own review');
        return true;
      }
      default:
        return false;
    }
  }
}

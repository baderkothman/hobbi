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

/**
 * Reports (BR-SAF-2..4). The target must exist and be one the reporter could see, **blocks
 * aside**: blocking someone and then reporting them is the normal sequence for a victim.
 *
 * Reports about users, clubs, activities and media are outside any club community, so they go
 * straight to the admins (`escalated`, per the report state machine) with no `club_id`: a club never
 * sees reports about itself, its activities or its media (BR-SAF-4). Community content (posts,
 * comments, stories) arrives with M9 and reviews with M10; until then those targets do not exist
 * (404). Messages (M8) are private, not community content, so they go to the admins too. The admin
 * queue is M13.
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
    if (!(await this.targetExists(reporter, input.targetType, input.targetId))) throw ProblemException.notFound('Nothing to report here.');
    try {
      const [row] = await this.db
        .insert(reports)
        .values({
          reporterUserId: reporter.id,
          targetType: input.targetType,
          targetId: input.targetId,
          reason: input.reason,
          details: input.details ?? null,
          status: 'escalated',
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
      default:
        return false; // post, comment, story, review: not built yet (M9, M10)
    }
  }
}

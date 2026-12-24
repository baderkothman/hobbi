import { Inject, Injectable } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import type { ClubReportPage, ClubReportsQuery, ClubReportView, ResolveClubReportRequest } from '@hobbi/validation';
import { AuditLogService } from '../../common/audit/audit-log.service.js';
import { ProblemException } from '../../common/http/problem.exception.js';
import { Cursors } from '../../common/pagination/cursor.js';
import { DRIZZLE, type Database, type Transaction } from '../../database/database.module.js';
import type { Principal } from '../auth/principal.js';
import { ClubAccess } from '../clubs/club-access.service.js';

interface ReportRow extends Record<string, unknown> {
  id: string;
  target_type: ClubReportView['targetType'];
  target_id: string;
  reason: ClubReportView['reason'];
  details: string | null;
  status: ClubReportView['status'];
  resolution_note: string | null;
  club_id: string;
  created_ms: number;
  at: string;
}

const COLUMNS = sql`r.id, r.target_type, r.target_id, r.reason, r.details, r.status, r.resolution_note, r.club_id,
  (extract(epoch FROM r.created_at) * 1000)::float8 AS created_ms, r.created_at::text AS at`;

const toView = (r: ReportRow): ClubReportView => ({
  id: r.id,
  targetType: r.target_type,
  targetId: r.target_id,
  reason: r.reason,
  details: r.details,
  status: r.status,
  resolutionNote: r.resolution_note,
  createdAt: new Date(r.created_ms).toISOString(),
});

/**
 * Reports about content inside a club's community (BR-SAF-2, BR-SAF-3, Q-40), handled by its
 * moderators: hide the content or dismiss the report, or escalate it to the Hobbi team. The
 * reporter is never revealed (BR-SAF-4). Every decision is audit-logged.
 */
@Injectable()
export class ClubReportsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly cursors: Cursors,
    private readonly clubAccess: ClubAccess,
    private readonly audit: AuditLogService,
  ) {}

  /** Oldest first, `open` by default. Escalated and closed reports stay visible, read-only. */
  async list(user: Principal, clubId: string, query: ClubReportsQuery): Promise<ClubReportPage> {
    await this.clubAccess.require(user, clubId, 'community.moderate');
    const scope = { club: clubId, status: query.status };
    const conditions: SQL[] = [sql`r.club_id = ${clubId}::uuid`, sql`r.status = ${query.status}::report_status`];
    if (query.cursor) {
      const after = this.cursors.decode<{ at: string; id: string }>(query.cursor, scope);
      conditions.push(sql`(r.created_at, r.id) > (${after.at}::timestamptz, ${after.id}::uuid)`);
    }
    const { rows } = await this.db.execute<ReportRow>(sql`
      SELECT ${COLUMNS} FROM reports r WHERE ${sql.join(conditions, sql` AND `)} ORDER BY r.created_at ASC, r.id ASC LIMIT ${query.limit + 1}`);
    const hasMore = rows.length > query.limit;
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return { data: page.map(toView), page: { hasMore, nextCursor: hasMore && last ? this.cursors.encode({ at: last.at, id: last.id }, scope) : null } };
  }

  /** `hide`: the content is hidden and every open club report about it is actioned. `dismiss`: this report only. */
  async resolve(user: Principal, reportId: string, input: ResolveClubReportRequest, requestId?: string): Promise<ClubReportView> {
    await this.db.transaction(async (tx) => {
      const report = await this.openReport(tx, user, reportId);
      if (input.action === 'hide') {
        await this.hideTarget(tx, report.target_type, report.target_id);
        await tx.execute(sql`
          UPDATE reports SET status = 'actioned', handled_by = ${user.id}::uuid, handled_at = now(), resolution_note = ${input.note ?? null}, updated_at = now()
          WHERE club_id = ${report.club_id}::uuid AND target_type = ${report.target_type}::report_target AND target_id = ${report.target_id}::uuid AND status = 'open'`);
      } else {
        await tx.execute(sql`
          UPDATE reports SET status = 'dismissed', handled_by = ${user.id}::uuid, handled_at = now(), resolution_note = ${input.note ?? null}, updated_at = now()
          WHERE id = ${reportId}::uuid`);
      }
      await this.audit.record(tx, {
        actor: user,
        action: input.action === 'hide' ? 'community.report.content_hidden' : 'community.report.dismissed',
        targetType: 'report',
        targetId: reportId,
        clubId: report.club_id,
        metadata: { note: input.note ?? null, reportedType: report.target_type, reportedId: report.target_id },
        requestId,
      });
    });
    return this.view(reportId);
  }

  /** Hands an open report to the Hobbi team (BR-SAF-3). The club keeps seeing it, read-only. */
  async escalate(user: Principal, reportId: string, note: string | undefined, requestId?: string): Promise<ClubReportView> {
    await this.db.transaction(async (tx) => {
      const report = await this.openReport(tx, user, reportId);
      await tx.execute(sql`UPDATE reports SET status = 'escalated', resolution_note = ${note ?? null}, updated_at = now() WHERE id = ${reportId}::uuid`);
      await this.audit.record(tx, {
        actor: user,
        action: 'community.report.escalated',
        targetType: 'report',
        targetId: reportId,
        clubId: report.club_id,
        metadata: { note: note ?? null },
        requestId,
      });
    });
    return this.view(reportId);
  }

  /** Reports without a club are the admins' alone: they look absent here. */
  private async openReport(tx: Transaction, user: Principal, reportId: string): Promise<ReportRow> {
    const { rows } = await tx.execute<ReportRow>(sql`SELECT ${COLUMNS} FROM reports r WHERE r.id = ${reportId}::uuid AND r.club_id IS NOT NULL FOR UPDATE OF r`);
    const report = rows[0];
    if (!report) throw ProblemException.notFound('No such report.');
    await this.clubAccess.require(user, report.club_id, 'community.moderate');
    if (report.status !== 'open') throw ProblemException.conflict('REPORT_NOT_OPEN', 'Report already handled');
    return report;
  }

  private async hideTarget(tx: Transaction, type: string, id: string): Promise<void> {
    const table = type === 'post' ? 'posts' : type === 'comment' ? 'post_comments' : type === 'story' ? 'stories' : null;
    if (!table) throw ProblemException.conflict('REPORT_NOT_CLUB', 'Nothing a club can hide');
    await tx.execute(sql`UPDATE ${sql.raw(table)} SET status = 'hidden' WHERE id = ${id}::uuid AND status = 'active'`);
    if (type === 'post') await tx.execute(sql`UPDATE posts SET pinned_at = NULL WHERE id = ${id}::uuid`);
  }

  private async view(reportId: string): Promise<ClubReportView> {
    const { rows } = await this.db.execute<ReportRow>(sql`SELECT ${COLUMNS} FROM reports r WHERE r.id = ${reportId}::uuid`);
    return toView(rows[0]!);
  }
}

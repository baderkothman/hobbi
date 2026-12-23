import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, ne, sql, type SQL } from 'drizzle-orm';
import type { ModerationCasePage, ModerationCaseQuery, ModerationCaseView } from '@hobbi/validation';
import { AuditLogService } from '../../common/audit/audit-log.service.js';
import { ProblemException } from '../../common/http/problem.exception.js';
import { Cursors } from '../../common/pagination/cursor.js';
import { DRIZZLE, type Database } from '../../database/database.module.js';
import { media, moderationCases } from '../../database/schema/index.js';
import type { Principal } from '../auth/principal.js';
import { MediaService } from '../media/media.service.js';

type Decision = 'approved' | 'rejected';

const caseColumns = {
  id: moderationCases.id,
  kind: moderationCases.kind,
  status: moderationCases.status,
  appealStatement: moderationCases.appealStatement,
  decisionReason: moderationCases.decisionReason,
  createdAt: moderationCases.createdAt,
  /** Exact (microsecond) timestamp text for cursors: a JS Date would truncate to milliseconds. */
  createdAtExact: sql<string>`${moderationCases.createdAt}::text`,
  escalatedAt: moderationCases.escalatedAt,
  decidedAt: moderationCases.decidedAt,
  decidedBy: moderationCases.decidedBy,
  mediaId: media.id,
  ownerUserId: media.ownerUserId,
  purpose: media.purpose,
  mediaKind: media.kind,
  contentType: media.contentType,
  sizeBytes: media.sizeBytes,
  width: media.width,
  height: media.height,
  durationMs: media.durationMs,
  mediaStatus: media.status,
  storageKey: media.storageKey,
};

const selectCases = (db: Database) =>
  db.select(caseColumns).from(moderationCases).innerJoin(media, eq(media.id, moderationCases.mediaId));

type CaseRow = Awaited<ReturnType<typeof selectCases>>[number];

/** The admin moderation queue (BR-MED-3, BR-MED-6, BR-ADM-2). */
@Injectable()
export class ModerationService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly mediaService: MediaService,
    private readonly audit: AuditLogService,
    private readonly cursors: Cursors,
  ) {}

  /** Oldest first, so the queue is worked in order. Deleted media drops out of the queue. */
  async list(query: ModerationCaseQuery): Promise<ModerationCasePage> {
    const scope = { status: query.status ?? null, kind: query.kind ?? null };
    const conditions: SQL[] = [
      query.status ? eq(moderationCases.status, query.status) : inArray(moderationCases.status, ['open', 'escalated']),
      ne(media.status, 'deleted'),
    ];
    if (query.kind) conditions.push(eq(moderationCases.kind, query.kind));
    if (query.cursor) {
      const after = this.cursors.decode<{ createdAt: string; id: string }>(query.cursor, scope);
      conditions.push(
        sql`(${moderationCases.createdAt}, ${moderationCases.id}) > (${after.createdAt}::timestamptz, ${after.id}::uuid)`,
      );
    }
    const rows = await selectCases(this.db)
      .where(and(...conditions))
      .orderBy(asc(moderationCases.createdAt), asc(moderationCases.id))
      .limit(query.limit + 1);

    const hasMore = rows.length > query.limit;
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      data: await Promise.all(page.map((row) => this.toView(row))),
      page: {
        hasMore,
        nextCursor: hasMore && last ? this.cursors.encode({ createdAt: last.createdAtExact, id: last.id }, scope) : null,
      },
    };
  }

  async get(caseId: string): Promise<ModerationCaseView> {
    const row = await this.findRow(caseId);
    if (!row) throw ProblemException.notFound();
    return this.toView(row);
  }

  approve(admin: Principal, caseId: string, requestId?: string): Promise<ModerationCaseView> {
    return this.decide(admin, caseId, 'approved', null, requestId);
  }

  reject(admin: Principal, caseId: string, reason: string, requestId?: string): Promise<ModerationCaseView> {
    return this.decide(admin, caseId, 'rejected', reason, requestId);
  }

  /** Open → escalated, for a second review (Q-15). Audit-logged in the same transaction. */
  async escalate(admin: Principal, caseId: string, note: string, requestId?: string): Promise<ModerationCaseView> {
    await this.db.transaction(async (tx) => {
      const [row] = await tx
        .update(moderationCases)
        .set({ status: 'escalated', escalatedAt: sql`now()`, escalationNote: note })
        .where(and(eq(moderationCases.id, caseId), eq(moderationCases.status, 'open')))
        .returning({ mediaId: moderationCases.mediaId });
      if (!row) throw await this.notOpen(caseId);
      await this.audit.record(tx, {
        actor: admin,
        action: 'moderation.case.escalated',
        targetType: 'moderation_case',
        targetId: caseId,
        metadata: { mediaId: row.mediaId, note },
        requestId,
      });
    });
    return this.get(caseId);
  }

  /**
   * Decides an open or escalated case and sets the media status to match, with the audit record,
   * in one transaction. A decided case cannot be decided again (409 `CASE_NOT_OPEN`).
   */
  private async decide(
    admin: Principal,
    caseId: string,
    decision: Decision,
    reason: string | null,
    requestId?: string,
  ): Promise<ModerationCaseView> {
    await this.db.transaction(async (tx) => {
      const [row] = await tx
        .update(moderationCases)
        .set({ status: decision, decisionReason: reason, decidedBy: admin.id, decidedAt: sql`now()` })
        .where(and(eq(moderationCases.id, caseId), inArray(moderationCases.status, ['open', 'escalated'])))
        .returning({ mediaId: moderationCases.mediaId, kind: moderationCases.kind });
      if (!row) throw await this.notOpen(caseId);
      await tx
        .update(media)
        .set({ status: decision, moderatedAt: sql`now()`, updatedAt: sql`now()` })
        .where(and(eq(media.id, row.mediaId), eq(media.status, 'pending_moderation')));
      await this.audit.record(tx, {
        actor: admin,
        action: `moderation.case.${decision}`,
        targetType: 'moderation_case',
        targetId: caseId,
        metadata: { mediaId: row.mediaId, kind: row.kind, ...(reason ? { reason } : {}) },
        requestId,
      });
    });
    return this.get(caseId);
  }

  private async notOpen(caseId: string): Promise<ProblemException> {
    return (await this.findRow(caseId))
      ? ProblemException.conflict('CASE_NOT_OPEN', 'Case already decided', 'Only open or escalated cases can change.')
      : ProblemException.notFound();
  }

  private async findRow(caseId: string): Promise<CaseRow | null> {
    const [row] = await selectCases(this.db).where(eq(moderationCases.id, caseId)).limit(1);
    return row ?? null;
  }

  private async toView(row: CaseRow): Promise<ModerationCaseView> {
    const link = row.mediaStatus === 'deleted' ? null : await this.mediaService.downloadLink({ storageKey: row.storageKey });
    return {
      id: row.id,
      kind: row.kind,
      status: row.status,
      appealStatement: row.appealStatement,
      decisionReason: row.decisionReason,
      createdAt: row.createdAt.toISOString(),
      escalatedAt: row.escalatedAt?.toISOString() ?? null,
      decidedAt: row.decidedAt?.toISOString() ?? null,
      decidedBy: row.decidedBy,
      media: {
        id: row.mediaId,
        ownerUserId: row.ownerUserId,
        purpose: row.purpose,
        kind: row.mediaKind,
        contentType: row.contentType,
        sizeBytes: row.sizeBytes,
        width: row.width,
        height: row.height,
        durationMs: row.durationMs,
        status: row.mediaStatus,
        url: link?.url ?? null,
      },
    };
  }
}

import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, notInArray, sql, type SQL } from 'drizzle-orm';
import type {
  AdminVerificationQuery,
  AdminVerificationRequestPage,
  AdminVerificationRequestView,
  RespondToInfoRequest,
  SubmitVerificationRequest,
  VerificationRequestView,
  VerificationStatusView,
} from '@hobbi/validation';
import { AuditLogService } from '../../common/audit/audit-log.service.js';
import { ProblemException } from '../../common/http/problem.exception.js';
import { Cursors } from '../../common/pagination/cursor.js';
import { DRIZZLE, type Database, type DbExecutor } from '../../database/database.module.js';
import { isUniqueViolation } from '../../database/errors.js';
import { clubs, clubVerificationDocuments, clubVerificationRequests, media } from '../../database/schema/index.js';
import type { Principal } from '../auth/principal.js';
import { MediaService } from '../media/media.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { ClubAccess } from './club-access.service.js';

type RequestRow = typeof clubVerificationRequests.$inferSelect;
type DocumentInput = SubmitVerificationRequest['documents'];

const OPEN = ['submitted', 'needs_info'] as const;

/** Club verification (BR-CLB-6/7). Club status is written in the same transaction as each request change. */
@Injectable()
export class VerificationService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly access: ClubAccess,
    private readonly media: MediaService,
    private readonly audit: AuditLogService,
    private readonly cursors: Cursors,
    private readonly notifications: NotificationsService,
  ) {}

  async submit(user: Principal, clubId: string, input: SubmitVerificationRequest): Promise<VerificationStatusView> {
    const { club } = await this.access.require(user, clubId, 'owner');
    if (club.verificationStatus === 'verified') {
      throw ProblemException.conflict('VERIFICATION_NOT_ALLOWED', 'Already verified');
    }
    await this.assertDocuments(clubId, input.documents);
    try {
      await this.db.transaction(async (tx) => {
        const [request] = await tx
          .insert(clubVerificationRequests)
          .values({ clubId, notes: input.notes ?? null, submittedBy: user.id })
          .returning({ id: clubVerificationRequests.id });
        await this.attach(tx, request!.id, input.documents);
        await tx.update(clubs).set({ verificationStatus: 'pending', updatedAt: sql`now()` }).where(eq(clubs.id, clubId));
      });
    } catch (error) {
      if (isUniqueViolation(error, 'club_verification_one_open_uq')) {
        throw ProblemException.conflict('VERIFICATION_ALREADY_OPEN', 'A request is already open');
      }
      throw error;
    }
    return this.status(user, clubId);
  }

  async status(user: Principal, clubId: string): Promise<VerificationStatusView> {
    const { club } = await this.access.require(user, clubId, 'owner');
    const rows = await this.db
      .select()
      .from(clubVerificationRequests)
      .where(eq(clubVerificationRequests.clubId, clubId))
      .orderBy(desc(clubVerificationRequests.submittedAt))
      .limit(6);
    const open = rows.find((row) => (OPEN as readonly string[]).includes(row.status)) ?? null;
    const views = await this.views(rows, false);
    return {
      status: club.verificationStatus,
      current: open ? views.get(open.id)! : null,
      history: rows.filter((row) => row !== open).slice(0, 5).map((row) => views.get(row.id)!),
    };
  }

  /** The owner answers an admin's request for more information; the request returns to review. */
  async respond(user: Principal, requestId: string, input: RespondToInfoRequest): Promise<VerificationStatusView> {
    const request = await this.findRequest(requestId);
    // Not this club's staff: the request does not exist for them (404). Staff but not owner: 403.
    if (!request || !(await this.access.membership(request.clubId, user.id))) throw ProblemException.notFound();
    await this.access.require(user, request.clubId, 'owner');
    if (input.documents?.length) await this.assertDocuments(request.clubId, input.documents);
    await this.db.transaction(async (tx) => {
      const [row] = await tx
        .update(clubVerificationRequests)
        .set({ status: 'submitted', responseNote: input.note, respondedAt: sql`now()` })
        .where(and(eq(clubVerificationRequests.id, requestId), eq(clubVerificationRequests.status, 'needs_info')))
        .returning({ id: clubVerificationRequests.id });
      if (!row) throw ProblemException.conflict('REQUEST_NOT_OPEN', 'No information was requested');
      if (input.documents?.length) await this.attach(tx, requestId, input.documents);
      await tx.update(clubs).set({ verificationStatus: 'pending', updatedAt: sql`now()` }).where(eq(clubs.id, request.clubId));
    });
    return this.status(user, request.clubId);
  }

  // ---------------------------------------------------------------- admin

  async adminList(query: AdminVerificationQuery): Promise<AdminVerificationRequestPage> {
    const status = query.status ?? 'submitted';
    const scope = { status };
    const conditions: SQL[] = [eq(clubVerificationRequests.status, status)];
    if (query.cursor) {
      const after = this.cursors.decode<{ at: string; id: string }>(query.cursor, scope);
      conditions.push(
        sql`(${clubVerificationRequests.submittedAt}, ${clubVerificationRequests.id}) > (${after.at}::timestamptz, ${after.id}::uuid)`,
      );
    }
    const rows = await this.db
      .select({ request: clubVerificationRequests, at: sql<string>`${clubVerificationRequests.submittedAt}::text` })
      .from(clubVerificationRequests)
      .where(and(...conditions))
      .orderBy(asc(clubVerificationRequests.submittedAt), asc(clubVerificationRequests.id))
      .limit(query.limit + 1);
    const hasMore = rows.length > query.limit;
    const page = rows.slice(0, query.limit);
    const views = await this.adminViews(page.map((row) => row.request), false);
    const last = page.at(-1);
    return {
      data: page.map((row) => views.get(row.request.id)!),
      page: { hasMore, nextCursor: hasMore && last ? this.cursors.encode({ at: last.at, id: last.request.id }, scope) : null },
    };
  }

  /** BR-ADM-4: opening a request with its document links is audit-logged. */
  async adminGet(admin: Principal, requestId: string, requestIdHeader?: string): Promise<AdminVerificationRequestView> {
    const request = await this.findRequest(requestId);
    if (!request) throw ProblemException.notFound();
    await this.audit.record(this.db, {
      actor: admin,
      action: 'verification.request.viewed',
      targetType: 'club_verification_request',
      targetId: requestId,
      clubId: request.clubId,
      requestId: requestIdHeader,
    });
    return (await this.adminViews([request], true)).get(requestId)!;
  }

  approve(admin: Principal, requestId: string, requestIdHeader?: string) {
    return this.decide(admin, requestId, { status: 'approved', club: 'verified' }, null, requestIdHeader);
  }

  reject(admin: Principal, requestId: string, reason: string, requestIdHeader?: string) {
    return this.decide(admin, requestId, { status: 'rejected', club: 'rejected' }, { decisionNote: reason }, requestIdHeader);
  }

  requestInfo(admin: Principal, requestId: string, note: string, requestIdHeader?: string) {
    return this.decide(admin, requestId, { status: 'needs_info', club: 'needs_info' }, { infoRequestNote: note }, requestIdHeader);
  }

  /** Only `submitted` requests can be decided; the club's status follows in the same transaction. */
  private async decide(
    admin: Principal,
    requestId: string,
    to: { status: 'approved' | 'rejected' | 'needs_info'; club: 'verified' | 'rejected' | 'needs_info' },
    notes: { decisionNote?: string; infoRequestNote?: string } | null,
    requestIdHeader?: string,
  ): Promise<AdminVerificationRequestView> {
    await this.db.transaction(async (tx) => {
      const [row] = await tx
        .update(clubVerificationRequests)
        .set({ status: to.status, ...notes, reviewedBy: admin.id, reviewedAt: sql`now()` })
        .where(and(eq(clubVerificationRequests.id, requestId), eq(clubVerificationRequests.status, 'submitted')))
        .returning({ clubId: clubVerificationRequests.clubId });
      if (!row) {
        throw (await this.findRequest(requestId))
          ? ProblemException.conflict('REQUEST_NOT_OPEN', 'Request is not awaiting review')
          : ProblemException.notFound();
      }
      const [club] = await tx
        .update(clubs)
        .set({ verificationStatus: to.club, updatedAt: sql`now()` })
        .where(eq(clubs.id, row.clubId))
        .returning({ name: clubs.name });
      const titles = { approved: 'Your club is verified', rejected: 'Verification declined', needs_info: 'Verification needs more information' } as const;
      await this.notifications.toClubOwner(
        tx,
        row.clubId,
        { type: 'verification.decided', title: titles[to.status], body: club!.name, data: { clubId: row.clubId, verificationRequestId: requestId } },
        admin.id,
      );
      await this.audit.record(tx, {
        actor: admin,
        action: `verification.request.${to.status}`,
        targetType: 'club_verification_request',
        targetId: requestId,
        clubId: row.clubId,
        metadata: notes ?? {},
        requestId: requestIdHeader,
      });
    });
    return (await this.adminViews([(await this.findRequest(requestId))!], false)).get(requestId)!;
  }

  // ------------------------------------------------------------- helpers

  /** Documents must be this club's own validated uploads with purpose `verification_document`. */
  private async assertDocuments(clubId: string, documents: DocumentInput): Promise<void> {
    const ids = documents.map((d) => d.mediaId);
    const rows = await this.db
      .select({ id: media.id })
      .from(media)
      .where(
        and(
          inArray(media.id, ids),
          eq(media.ownerClubId, clubId),
          eq(media.purpose, 'verification_document'),
          eq(media.status, 'approved'),
        ),
      );
    if (rows.length !== ids.length) {
      throw ProblemException.businessRule(
        'INVALID_DOCUMENT',
        'Invalid document',
        'Upload each document for this club with purpose "verification_document" and complete the upload first.',
      );
    }
  }

  private async attach(tx: DbExecutor, requestId: string, documents: DocumentInput): Promise<void> {
    await tx
      .insert(clubVerificationDocuments)
      .values(documents.map((d) => ({ requestId, mediaId: d.mediaId, type: d.type })))
      .onConflictDoNothing();
  }

  private async findRequest(requestId: string): Promise<RequestRow | null> {
    const [row] = await this.db.select().from(clubVerificationRequests).where(eq(clubVerificationRequests.id, requestId)).limit(1);
    return row ?? null;
  }

  private async views(rows: RequestRow[], withLinks: boolean): Promise<Map<string, VerificationRequestView>> {
    const ids = rows.map((row) => row.id);
    const docs = ids.length
      ? await this.db
          .select({
            requestId: clubVerificationDocuments.requestId,
            mediaId: media.id,
            type: clubVerificationDocuments.type,
            contentType: media.contentType,
            sizeBytes: media.sizeBytes,
            storageKey: media.storageKey,
            status: media.status,
          })
          .from(clubVerificationDocuments)
          .innerJoin(media, eq(media.id, clubVerificationDocuments.mediaId))
          .where(and(inArray(clubVerificationDocuments.requestId, ids), notInArray(media.status, ['deleted'])))
          .orderBy(asc(clubVerificationDocuments.createdAt))
      : [];
    const result = new Map<string, VerificationRequestView>();
    for (const row of rows) {
      const mine = docs.filter((d) => d.requestId === row.id);
      result.set(row.id, {
        id: row.id,
        status: row.status,
        notes: row.notes,
        responseNote: row.responseNote,
        infoRequestNote: row.infoRequestNote,
        decisionNote: row.decisionNote,
        submittedAt: row.submittedAt.toISOString(),
        reviewedAt: row.reviewedAt?.toISOString() ?? null,
        documents: await Promise.all(
          mine.map(async (d) => ({
            mediaId: d.mediaId,
            type: d.type,
            contentType: d.contentType,
            sizeBytes: d.sizeBytes,
            url: withLinks ? (await this.media.downloadLink({ storageKey: d.storageKey })).url : null,
          })),
        ),
      });
    }
    return result;
  }

  private async adminViews(rows: RequestRow[], withLinks: boolean): Promise<Map<string, AdminVerificationRequestView>> {
    const base = await this.views(rows, withLinks);
    const clubRows = rows.length
      ? await this.db
          .select({ id: clubs.id, slug: clubs.slug, name: clubs.name })
          .from(clubs)
          .where(inArray(clubs.id, [...new Set(rows.map((row) => row.clubId))]))
      : [];
    const result = new Map<string, AdminVerificationRequestView>();
    for (const row of rows) {
      result.set(row.id, { ...base.get(row.id)!, club: clubRows.find((c) => c.id === row.clubId)!, submittedBy: row.submittedBy });
    }
    return result;
  }
}

import { Inject, Injectable } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import type {
  AdminActivitiesQuery,
  AdminActivityPage,
  AdminActivitySummary,
  AdminReportPage,
  AdminReportsQuery,
  AdminReportSummary,
  AdminReportView,
  RemoveContentRequest,
  ReportTargetSummary,
} from '@hobbi/validation';
import { AuditLogService } from '../../common/audit/audit-log.service.js';
import { ProblemException } from '../../common/http/problem.exception.js';
import { Cursors } from '../../common/pagination/cursor.js';
import { DRIZZLE, type Database, type Transaction } from '../../database/database.module.js';
import type { Principal } from '../auth/principal.js';
import { MediaRepository } from '../media/media.repository.js';
import { CLUB_PURPOSE_NEED, MediaService, stagingKeyFor } from '../media/media.service.js';
import { MessagingService } from '../messaging/messaging.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { AdminAccountsService, type AfterCommit, contains } from './admin-accounts.service.js';

const ms = (column: string) => sql.raw(`(extract(epoch FROM ${column}) * 1000)::float8`);
const iso = (value: number | null) => (value === null ? null : new Date(value).toISOString());

interface ActivityRow extends Record<string, unknown> {
  id: string;
  title: string;
  status: AdminActivitySummary['status'];
  unpublished_by_admin: boolean;
  club_id: string;
  club_name: string;
  club_status: 'active' | 'suspended';
  next_ms: number | null;
  created_ms: number;
  at: string;
}

interface ReportRow extends Record<string, unknown> {
  id: string;
  target_type: AdminReportSummary['targetType'];
  target_id: string;
  reason: AdminReportSummary['reason'];
  details: string | null;
  status: AdminReportSummary['status'];
  reporter_id: string;
  reporter_name: string;
  handled_by: string | null;
  handled_ms: number | null;
  resolution_note: string | null;
  created_ms: number;
  at: string;
}

const REPORT_COLUMNS = sql`r.id, r.target_type, r.target_id, r.reason, r.details, r.status, r.reporter_user_id AS reporter_id,
  p.display_name AS reporter_name, r.handled_by, ${ms('r.handled_at')} AS handled_ms, r.resolution_note,
  ${ms('r.created_at')} AS created_ms, r.created_at::text AS at`;

function toReport(r: ReportRow): AdminReportSummary {
  return {
    id: r.id,
    targetType: r.target_type,
    targetId: r.target_id,
    reason: r.reason,
    details: r.details,
    status: r.status,
    reporter: { id: r.reporter_id, displayName: r.reporter_name },
    handledBy: r.handled_by,
    handledAt: iso(r.handled_ms),
    resolutionNote: r.resolution_note,
    createdAt: new Date(r.created_ms).toISOString(),
  };
}

const GONE: ReportTargetSummary = { exists: false, label: null, status: null, ownerUserId: null, clubId: null, body: null };

/**
 * Activities and the report queue for platform admins (M13, BR-SAF-3). Removing reported content
 * acts on the target, marks every open report about it `actioned`, and writes the audit record,
 * all in one transaction. The reporter is never named to anyone else (BR-SAF-4).
 */
@Injectable()
export class AdminContentService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly cursors: Cursors,
    private readonly audit: AuditLogService,
    private readonly accounts: AdminAccountsService,
    private readonly notifications: NotificationsService,
    private readonly messaging: MessagingService,
    private readonly mediaRepo: MediaRepository,
    private readonly media: MediaService,
  ) {}

  // ------------------------------------------------------------- activities

  async listActivities(query: AdminActivitiesQuery): Promise<AdminActivityPage> {
    const scope = { status: query.status ?? null, club: query.clubId ?? null, locked: query.unpublishedByAdmin ?? null, q: query.q ?? null };
    const conditions: SQL[] = [sql`true`];
    if (query.status) conditions.push(sql`a.status = ${query.status}::activity_status`);
    if (query.clubId) conditions.push(sql`a.club_id = ${query.clubId}::uuid`);
    if (query.unpublishedByAdmin !== undefined) conditions.push(sql`a.unpublished_by_admin = ${query.unpublishedByAdmin}`);
    if (query.q) conditions.push(sql`a.title ILIKE ${contains(query.q)}`);
    if (query.cursor) {
      const after = this.cursors.decode<{ at: string; id: string }>(query.cursor, scope);
      conditions.push(sql`(a.created_at, a.id) < (${after.at}::timestamptz, ${after.id}::uuid)`);
    }
    const rows = await this.activityRows(sql.join(conditions, sql` AND `), query.limit + 1);
    const hasMore = rows.length > query.limit;
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      data: page.map(toActivity),
      page: { hasMore, nextCursor: hasMore && last ? this.cursors.encode({ at: last.at, id: last.id }, scope) : null },
    };
  }

  private async activityRows(where: SQL, limit: number): Promise<ActivityRow[]> {
    const { rows } = await this.db.execute<ActivityRow>(sql`
      SELECT a.id, a.title, a.status, a.unpublished_by_admin, k.id AS club_id, k.name AS club_name, k.status AS club_status,
             (SELECT ${ms('min(x.starts_at)')} FROM activity_sessions x WHERE x.activity_id = a.id AND x.status = 'scheduled' AND x.starts_at > now()) AS next_ms,
             ${ms('a.created_at')} AS created_ms, a.created_at::text AS at
      FROM activities a JOIN clubs k ON k.id = a.club_id
      WHERE ${where}
      ORDER BY a.created_at DESC, a.id DESC LIMIT ${limit}`);
    return rows;
  }

  async unpublishActivity(admin: Principal, activityId: string, reason: string, requestId?: string): Promise<AdminActivitySummary> {
    await this.db.transaction((tx) => this.unpublishIn(tx, admin, activityId, reason, requestId, { requirePublished: true }));
    const [row] = await this.activityRows(sql`a.id = ${activityId}::uuid`, 1);
    return toActivity(row!);
  }

  /**
   * BR-ACT-3: unpublished and locked (`unpublished_by_admin`), so the club cannot publish it again.
   * Bookings are kept. Staff with `activities.manage` are notified (Q-37).
   */
  private async unpublishIn(
    tx: Transaction,
    admin: Principal,
    activityId: string,
    reason: string,
    requestId: string | undefined,
    { requirePublished }: { requirePublished: boolean },
  ): Promise<void> {
    const { rows } = await tx.execute<{ status: string; club_id: string; title: string }>(
      sql`SELECT status, club_id, title FROM activities WHERE id = ${activityId}::uuid FOR UPDATE`,
    );
    const activity = rows[0];
    if (!activity) throw ProblemException.notFound('No such activity.');
    if (requirePublished && activity.status !== 'published') {
      throw ProblemException.conflict('ACTIVITY_INVALID_STATE', 'Only published activities can be unpublished');
    }
    await tx.execute(sql`
      UPDATE activities SET status = CASE WHEN status = 'published' THEN 'unpublished'::activity_status ELSE status END,
                            unpublished_by_admin = true, updated_at = now()
      WHERE id = ${activityId}::uuid`);
    await this.audit.record(tx, {
      actor: admin,
      action: 'admin.activity.unpublished',
      targetType: 'activity',
      targetId: activityId,
      clubId: activity.club_id,
      metadata: { reason, previousStatus: activity.status },
      requestId,
    });
    await this.notifications.toClubStaff(
      tx,
      activity.club_id,
      'activities.manage',
      { type: 'activity.unpublished', title: activity.title, body: `Unpublished by Hobbi: ${reason}`, data: { activityId, clubId: activity.club_id } },
      admin.id,
    );
  }

  // ---------------------------------------------------------------- reports

  /** The queue (`open` and `escalated`) by default, oldest first. */
  async listReports(query: AdminReportsQuery): Promise<AdminReportPage> {
    const scope = { status: query.status ?? 'queue', targetType: query.targetType ?? null };
    // Q-40: the admins' queue is everything escalated, plus open reports that no club handles.
    const conditions: SQL[] = [query.status ? sql`r.status = ${query.status}::report_status` : sql`(r.status = 'escalated' OR (r.status = 'open' AND r.club_id IS NULL))`];
    if (query.targetType) conditions.push(sql`r.target_type = ${query.targetType}::report_target`);
    if (query.cursor) {
      const after = this.cursors.decode<{ at: string; id: string }>(query.cursor, scope);
      conditions.push(sql`(r.created_at, r.id) > (${after.at}::timestamptz, ${after.id}::uuid)`);
    }
    const { rows } = await this.db.execute<ReportRow>(sql`
      SELECT ${REPORT_COLUMNS} FROM reports r JOIN user_profiles p ON p.user_id = r.reporter_user_id
      WHERE ${sql.join(conditions, sql` AND `)}
      ORDER BY r.created_at ASC, r.id ASC LIMIT ${query.limit + 1}`);
    const hasMore = rows.length > query.limit;
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      data: page.map(toReport),
      page: { hasMore, nextCursor: hasMore && last ? this.cursors.encode({ at: last.at, id: last.id }, scope) : null },
    };
  }

  /** The report and its target as it is now. Viewing a reported message is audit-logged: it is private content. */
  async getReport(admin: Principal, reportId: string, requestId?: string): Promise<AdminReportView> {
    const view = await this.reportView(reportId);
    if (view.targetType === 'message') {
      await this.audit.record(this.db, {
        actor: admin,
        action: 'admin.report.message_viewed',
        targetType: 'message',
        targetId: view.targetId,
        metadata: { reportId },
        requestId,
      });
    }
    return view;
  }

  /** The view without the read audit: what write paths return. */
  private async reportView(reportId: string): Promise<AdminReportView> {
    const report = await this.reportRow(this.db, reportId);
    const target = await this.targetSummary(report.target_type, report.target_id);
    const { rows } = await this.db.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM reports
      WHERE target_type = ${report.target_type}::report_target AND target_id = ${report.target_id}::uuid
        AND status IN ('open', 'escalated') AND id <> ${reportId}::uuid`);
    return { ...toReport(report), target, otherOpenReports: rows[0]?.n ?? 0 };
  }

  /** Closes this report only. Its reporter can then report the same target again. */
  async dismissReport(admin: Principal, reportId: string, note: string | undefined, requestId?: string): Promise<AdminReportView> {
    await this.db.transaction(async (tx) => {
      const report = await this.reportRow(tx, reportId, true);
      if (report.status !== 'open' && report.status !== 'escalated') throw ProblemException.conflict('REPORT_NOT_OPEN', 'Report already handled');
      await tx.execute(sql`
        UPDATE reports SET status = 'dismissed', handled_by = ${admin.id}::uuid, handled_at = now(), resolution_note = ${note ?? null}, updated_at = now()
        WHERE id = ${reportId}::uuid`);
      await this.audit.record(tx, {
        actor: admin,
        action: 'admin.report.dismissed',
        targetType: 'report',
        targetId: reportId,
        metadata: { note: note ?? null, reportedType: report.target_type, reportedId: report.target_id },
        requestId,
      });
    });
    return this.reportView(reportId);
  }

  /**
   * Acts on the reported target (Q-38), per type:
   * - `message`: removed for its participants, kept for review; the author is told;
   * - `media`: deleted and detached wherever it is used; its owner is told;
   * - `activity`: unpublished and locked; the club is told;
   * - `user` / `club`: suspended (BR-ACC-7, BR-CLB-9).
   *
   * `suspendAuthor` also suspends whoever is responsible: the person, or the club for club content.
   * Every open report about the target becomes `actioned`.
   */
  async removeContent(admin: Principal, reportId: string, input: RemoveContentRequest, requestId?: string): Promise<AdminReportView> {
    const after = await this.db.transaction(async (tx): Promise<AfterCommit[]> => {
      const report = await this.reportRow(tx, reportId, true);
      if (report.status !== 'open' && report.status !== 'escalated') throw ProblemException.conflict('REPORT_NOT_OPEN', 'Report already handled');
      const work: AfterCommit[] = [];
      let alreadySuspended = false;
      let responsible: { userId?: string; clubId?: string } = {};
      const targetId = report.target_id;
      switch (report.target_type) {
        case 'user':
          // Already suspended (reported again since): nothing more to do; the reports still close.
          if (await this.userIsSuspended(tx, targetId)) alreadySuspended = true;
          else work.push(...(await this.accounts.suspendUserIn(tx, admin, targetId, input.reason, requestId)));
          break;
        case 'club':
          if (await this.clubIsActive(tx, targetId)) await this.accounts.suspendClubIn(tx, admin, targetId, input.reason, requestId);
          else alreadySuspended = true;
          break;
        case 'activity': {
          await this.unpublishIn(tx, admin, targetId, input.reason, requestId, { requirePublished: false });
          const { rows } = await tx.execute<{ club_id: string }>(sql`SELECT club_id FROM activities WHERE id = ${targetId}::uuid`);
          responsible = { clubId: rows[0]?.club_id };
          break;
        }
        case 'message': {
          const removed = await this.messaging.remove(tx, targetId, admin.id);
          if (removed) {
            responsible = removed.senderClubId ? { clubId: removed.senderClubId } : { userId: removed.senderUserId ?? undefined };
            await this.notifyRemoval(tx, admin, responsible, 'messaging', 'Your message was removed', input.reason, { conversationId: removed.conversationId, messageId: targetId });
            work.push(() => this.messaging.announceRemoved(removed.conversationId, targetId));
          }
          break;
        }
        case 'media': {
          const { rows } = await tx.execute<{ owner_user_id: string; owner_club_id: string | null; purpose: string }>(
            sql`SELECT owner_user_id, owner_club_id, purpose FROM media WHERE id = ${targetId}::uuid`,
          );
          const key = await this.mediaRepo.markDeletedIn(tx, targetId);
          const owner = rows[0];
          if (owner && key) {
            responsible = owner.owner_club_id ? { clubId: owner.owner_club_id } : { userId: owner.owner_user_id };
            const need = CLUB_PURPOSE_NEED[owner.purpose as keyof typeof CLUB_PURPOSE_NEED] ?? 'club.profile';
            await this.notifyRemoval(tx, admin, responsible, need === 'owner' ? 'club.profile' : need, 'Your image was removed', input.reason, { mediaId: targetId });
            work.push(() => this.media.deleteObjects([key, stagingKeyFor(key)]));
          }
          break;
        }
        case 'post':
        case 'comment':
        case 'story': {
          const table = report.target_type === 'post' ? 'posts' : report.target_type === 'comment' ? 'post_comments' : 'stories';
          const { rows } = await tx.execute<{ author_user_id: string; acting_club_id: string | null }>(sql`
            UPDATE ${sql.raw(table)} SET status = 'removed' WHERE id = ${targetId}::uuid AND status <> 'removed'
            RETURNING author_user_id, acting_club_id`);
          if (report.target_type === 'post') await tx.execute(sql`UPDATE posts SET pinned_at = NULL WHERE id = ${targetId}::uuid`);
          const removed = rows[0];
          if (removed) {
            responsible = removed.acting_club_id ? { clubId: removed.acting_club_id } : { userId: removed.author_user_id };
            await this.notifyRemoval(tx, admin, responsible, 'community.moderate', `Your ${report.target_type} was removed`, input.reason, { [`${report.target_type}Id`]: targetId });
          }
          break;
        }
        case 'review': {
          const { rows } = await tx.execute<{ author_user_id: string }>(sql`
            UPDATE reviews SET status = 'removed', updated_at = now() WHERE id = ${targetId}::uuid AND status <> 'removed' RETURNING author_user_id`);
          if (rows[0]) {
            responsible = { userId: rows[0].author_user_id };
            await this.notifyRemoval(tx, admin, responsible, 'community.moderate', 'Your review was removed', input.reason, { reviewId: targetId });
          }
          break;
        }
        default:
          throw ProblemException.notFound('Nothing to remove.');
      }
      let suspended: string | null = null;
      if (input.suspendAuthor && report.target_type !== 'user' && report.target_type !== 'club') {
        if (responsible.clubId) {
          if (await this.clubIsActive(tx, responsible.clubId)) {
            await this.accounts.suspendClubIn(tx, admin, responsible.clubId, input.reason, requestId);
            suspended = `club:${responsible.clubId}`;
          } else alreadySuspended = true;
        } else if (responsible.userId) {
          // A repeat offender may already be suspended: the removal still goes through.
          if (await this.userIsSuspended(tx, responsible.userId)) alreadySuspended = true;
          else {
            work.push(...(await this.accounts.suspendUserIn(tx, admin, responsible.userId, input.reason, requestId)));
            suspended = `user:${responsible.userId}`;
          }
        }
      }
      const { rows: actioned } = await tx.execute<{ id: string }>(sql`
        UPDATE reports SET status = 'actioned', handled_by = ${admin.id}::uuid, handled_at = now(), resolution_note = ${input.reason}, updated_at = now()
        WHERE target_type = ${report.target_type}::report_target AND target_id = ${targetId}::uuid AND status IN ('open', 'escalated')
        RETURNING id`);
      await this.audit.record(tx, {
        actor: admin,
        action: 'admin.report.content_removed',
        targetType: report.target_type,
        targetId,
        clubId: responsible.clubId ?? null,
        metadata: { reason: input.reason, reportId, reportsActioned: actioned.length, suspended, alreadySuspended },
        requestId,
      });
      return work;
    });
    await this.accounts.runAfterCommit(after);
    return this.reportView(reportId);
  }

  // ---------------------------------------------------------------- helpers

  private async reportRow(executor: Database | Transaction, reportId: string, lock = false): Promise<ReportRow> {
    const { rows } = await executor.execute<ReportRow>(sql`
      SELECT ${REPORT_COLUMNS} FROM reports r JOIN user_profiles p ON p.user_id = r.reporter_user_id
      WHERE r.id = ${reportId}::uuid ${lock ? sql`FOR UPDATE OF r` : sql``}`);
    if (!rows[0]) throw ProblemException.notFound('No such report.');
    return rows[0];
  }

  private async userIsSuspended(tx: Transaction, userId: string): Promise<boolean> {
    const { rows } = await tx.execute(sql`SELECT 1 FROM users WHERE id = ${userId}::uuid AND status = 'suspended'`);
    return rows.length > 0;
  }

  private async clubIsActive(tx: Transaction, clubId: string): Promise<boolean> {
    const { rows } = await tx.execute(sql`SELECT 1 FROM clubs WHERE id = ${clubId}::uuid AND status = 'active' AND deleted_at IS NULL`);
    return rows.length > 0;
  }

  /** `content.removed` to the person, or to the club's staff holding `permission` (Q-37). */
  private async notifyRemoval(
    tx: Transaction,
    admin: Principal,
    responsible: { userId?: string; clubId?: string },
    permission: 'messaging' | 'club.profile' | 'activities.manage' | 'community.moderate',
    title: string,
    reason: string,
    data: Record<string, string>,
  ): Promise<void> {
    const content = { type: 'content.removed' as const, title, body: `Removed by Hobbi: ${reason}`, data };
    if (responsible.clubId) await this.notifications.toClubStaff(tx, responsible.clubId, permission, { ...content, data: { ...data, clubId: responsible.clubId } }, admin.id);
    else if (responsible.userId) await this.notifications.toUsers(tx, [responsible.userId], content, admin.id);
  }

  /** The target as it is now; for a message, that message only. */
  private async targetSummary(type: AdminReportSummary['targetType'], id: string): Promise<ReportTargetSummary> {
    const one = async <T extends Record<string, unknown>>(query: SQL) => (await this.db.execute<T>(query)).rows[0];
    switch (type) {
      case 'user': {
        const r = await one<{ name: string; status: string }>(
          sql`SELECT p.display_name AS name, u.status FROM users u JOIN user_profiles p ON p.user_id = u.id WHERE u.id = ${id}::uuid`,
        );
        return r ? { exists: true, label: r.name, status: r.status, ownerUserId: id, clubId: null, body: null } : GONE;
      }
      case 'club': {
        const r = await one<{ name: string; status: string }>(sql`SELECT name, status FROM clubs WHERE id = ${id}::uuid AND deleted_at IS NULL`);
        return r ? { exists: true, label: r.name, status: r.status, ownerUserId: null, clubId: id, body: null } : GONE;
      }
      case 'activity': {
        const r = await one<{ title: string; status: string; club_id: string }>(sql`SELECT title, status, club_id FROM activities WHERE id = ${id}::uuid`);
        return r ? { exists: true, label: r.title, status: r.status, ownerUserId: null, clubId: r.club_id, body: null } : GONE;
      }
      case 'media': {
        const r = await one<{ purpose: string; status: string; owner_user_id: string; owner_club_id: string | null }>(
          sql`SELECT purpose, status, owner_user_id, owner_club_id FROM media WHERE id = ${id}::uuid`,
        );
        return r
          ? { exists: r.status !== 'deleted', label: r.purpose, status: r.status, ownerUserId: r.owner_club_id ? null : r.owner_user_id, clubId: r.owner_club_id, body: null }
          : GONE;
      }
      case 'message': {
        const r = await one<{ body: string; removed: boolean; sender_user_id: string | null; sender_club_id: string | null }>(sql`
          SELECT body, removed_at IS NOT NULL AS removed, sender_user_id, sender_club_id FROM messages WHERE id = ${id}::uuid`);
        return r
          ? {
              exists: true,
              label: null,
              status: r.removed ? 'removed' : 'visible',
              ownerUserId: r.sender_club_id ? null : r.sender_user_id,
              clubId: r.sender_club_id,
              body: r.body,
            }
          : GONE;
      }
      case 'post':
      case 'comment':
      case 'story': {
        const r = await one<{ body: string | null; status: string; author_user_id: string; acting_club_id: string | null; community_club_id: string | null }>(
          type === 'post'
            ? sql`SELECT body, status, author_user_id, acting_club_id, community_club_id FROM posts WHERE id = ${id}::uuid`
            : type === 'comment'
              ? sql`SELECT c.body, c.status, c.author_user_id, c.acting_club_id, p.community_club_id FROM post_comments c JOIN posts p ON p.id = c.post_id WHERE c.id = ${id}::uuid`
              : sql`SELECT caption AS body, status, author_user_id, acting_club_id, NULL::uuid AS community_club_id FROM stories WHERE id = ${id}::uuid`,
        );
        return r
          ? {
              exists: true,
              label: null,
              status: r.status,
              ownerUserId: r.acting_club_id ? null : r.author_user_id,
              clubId: r.acting_club_id ?? r.community_club_id,
              body: r.body,
            }
          : GONE;
      }
      case 'review': {
        const r = await one<{ body: string | null; rating: number; status: string; author_user_id: string; club_id: string }>(
          sql`SELECT body, rating, status, author_user_id, club_id FROM reviews WHERE id = ${id}::uuid`,
        );
        return r ? { exists: true, label: `${r.rating}/5`, status: r.status, ownerUserId: r.author_user_id, clubId: r.club_id, body: r.body } : GONE;
      }
      default:
        return GONE;
    }
  }
}

function toActivity(r: ActivityRow): AdminActivitySummary {
  return {
    id: r.id,
    title: r.title,
    status: r.status,
    unpublishedByAdmin: r.unpublished_by_admin,
    club: { id: r.club_id, name: r.club_name, status: r.club_status },
    nextSessionAt: iso(r.next_ms),
    createdAt: new Date(r.created_ms).toISOString(),
  };
}

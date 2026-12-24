import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { OnOutboxMessage, Outbox, type OutboxHandlerContext } from '@nestjs/outbox';
import { sql, type SQL } from 'drizzle-orm';
import {
  campaignShapeIssue,
  type AdminCampaignsQuery,
  type CampaignAudience,
  type CampaignPage,
  type CampaignsQuery,
  type CampaignType,
  type CampaignView,
  type CreateCampaignRequest,
  type UpdateCampaignRequest,
} from '@hobbi/validation';
import { AppConfig } from '../../common/config/app-config.module.js';
import { ProblemException } from '../../common/http/problem.exception.js';
import { Cursors } from '../../common/pagination/cursor.js';
import { DRIZZLE, type Database, type DbExecutor, type Transaction } from '../../database/database.module.js';
import type { Principal } from '../auth/principal.js';
import { ClubAccess } from '../clubs/club-access.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';

export const CAMPAIGN_TOPIC = 'campaign.dispatch';

const ms = (column: string) => sql.raw(`(extract(epoch FROM ${column}) * 1000)::float8`);
const iso = (value: number | null) => (value === null ? null : new Date(value).toISOString());

interface CampaignRow extends Record<string, unknown> {
  id: string;
  club_id: string;
  type: CampaignType;
  audience: CampaignAudience;
  title: string;
  body: string;
  session_id: string | null;
  activity_id: string | null;
  status: CampaignView['status'];
  scheduled_ms: number | null;
  sent_ms: number | null;
  recipient_count: number;
  failure_reason: string | null;
  created_ms: number;
  at: string;
}

const COLUMNS = sql`c.id, c.club_id, c.type, c.audience, c.title, c.body, c.session_id, c.activity_id, c.status,
  ${ms('c.scheduled_at')} AS scheduled_ms, ${ms('c.sent_at')} AS sent_ms, c.recipient_count, c.failure_reason,
  ${ms('c.created_at')} AS created_ms, c.created_at::text AS at`;

const toView = (r: CampaignRow): CampaignView => ({
  id: r.id,
  clubId: r.club_id,
  type: r.type,
  audience: r.audience,
  title: r.title,
  body: r.body,
  sessionId: r.session_id,
  activityId: r.activity_id,
  status: r.status,
  scheduledAt: iso(r.scheduled_ms),
  sentAt: iso(r.sent_ms),
  recipientCount: r.recipient_count,
  failureReason: r.failure_reason,
  createdAt: new Date(r.created_ms).toISOString(),
});

const invalidState = (title: string) => ProblemException.conflict('CAMPAIGN_INVALID_STATE', title);
const subscriptionRequired = () =>
  ProblemException.businessRule('SUBSCRIPTION_REQUIRED', 'Active subscription required', 'Campaigns need an active Hobbi subscription (BR-CMP-1, Q-07).');

/**
 * The people a campaign reaches (BR-CMP-2, Q-54, Q-55): explorers whose account is `active`
 * (never suspended, deleted or awaiting deletion). Blocks do not apply: a campaign comes from the
 * club (Q-34). Returns a query of `user_id`.
 */
export function audienceSql(c: { clubId: string; type: CampaignType; audience: CampaignAudience; sessionId: string | null }): SQL {
  const club = sql`${c.clubId}::uuid`;
  let source: SQL;
  switch (c.audience) {
    case 'followers':
      // BR-SOC-2 / Q-48: muting a club stops its promotions; other campaigns still reach muted followers (Q-54).
      source = sql`SELECT f.user_id FROM club_follows f WHERE f.club_id = ${club} ${c.type === 'promotion' ? sql`AND NOT f.muted` : sql``}`;
      break;
    case 'members':
      source = sql`SELECT m.user_id FROM club_memberships m WHERE m.club_id = ${club} AND m.status = 'active'`;
      break;
    case 'past_participants':
      source = sql`SELECT b.explorer_id FROM bookings b JOIN activity_sessions s ON s.id = b.session_id JOIN activities a ON a.id = s.activity_id
        WHERE a.club_id = ${club} AND b.status = 'approved' AND s.starts_at <= now() AND s.starts_at > now() - interval '12 months'`;
      break;
    case 'session_participants':
      source = sql`SELECT b.explorer_id FROM bookings b WHERE b.session_id = ${c.sessionId}::uuid AND b.status = 'approved'`;
      break;
  }
  return sql`SELECT DISTINCT au.id AS user_id FROM (${source}) AS src(user_id)
    JOIN users au ON au.id = src.user_id AND au.account_type = 'explorer' AND au.status = 'active'`;
}

/** Campaigns (BR-CMP-1..4, Q-16). Staff with `campaigns.manage` of the club, with an active subscription. */
@Injectable()
export class CampaignsService {
  private readonly logger = new Logger(CampaignsService.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly cursors: Cursors,
    private readonly clubAccess: ClubAccess,
    private readonly notifications: NotificationsService,
    private readonly outbox: Outbox,
    private readonly config: AppConfig,
  ) {}

  // ------------------------------------------------------------- drafts

  async create(user: Principal, clubId: string, input: CreateCampaignRequest): Promise<CampaignView> {
    await this.requireOperating(user, clubId);
    await this.checkTargets(this.db, clubId, input.type, input.sessionId ?? null, input.activityId ?? null);
    const { rows } = await this.db.execute<{ id: string }>(sql`
      INSERT INTO campaigns (club_id, created_by, type, audience, title, body, session_id, activity_id)
      VALUES (${clubId}::uuid, ${user.id}::uuid, ${input.type}::campaign_type, ${input.audience}::campaign_audience, ${input.title}, ${input.body},
              ${input.sessionId ?? null}::uuid, ${input.activityId ?? null}::uuid)
      RETURNING id`);
    return this.view(rows[0]!.id);
  }

  async list(user: Principal, clubId: string, query: CampaignsQuery): Promise<CampaignPage> {
    await this.clubAccess.require(user, clubId, 'campaigns.manage');
    return this.page([sql`c.club_id = ${clubId}::uuid`], query, { club: clubId, status: query.status ?? null });
  }

  /** Every club's campaigns, newest first (`admin.listCampaigns`). */
  async listAll(query: AdminCampaignsQuery): Promise<CampaignPage> {
    const where: SQL[] = [];
    if (query.clubId) where.push(sql`c.club_id = ${query.clubId}::uuid`);
    return this.page(where, query, { admin: true, club: query.clubId ?? null, status: query.status ?? null });
  }

  async get(user: Principal, campaignId: string): Promise<CampaignView> {
    await this.access(user, campaignId);
    return this.view(campaignId);
  }

  /** Drafts only (BR-CMP-4); the type and audience rules hold for the result. */
  async update(user: Principal, campaignId: string, input: UpdateCampaignRequest): Promise<CampaignView> {
    await this.db.transaction(async (tx) => {
      const current = await this.lock(tx, user, campaignId);
      if (current.status !== 'draft') throw invalidState('Only drafts can be edited');
      const next = {
        type: input.type ?? current.type,
        audience: input.audience ?? current.audience,
        sessionId: input.sessionId === undefined ? current.session_id : input.sessionId,
        activityId: input.activityId === undefined ? current.activity_id : input.activityId,
      };
      const issue = campaignShapeIssue(next);
      if (issue) throw ProblemException.businessRule('INVALID_CAMPAIGN_TARGET', 'Type and audience do not fit', issue.message);
      await this.checkTargets(tx, current.club_id, next.type, next.sessionId, next.activityId);
      await tx.execute(sql`
        UPDATE campaigns SET type = ${next.type}::campaign_type, audience = ${next.audience}::campaign_audience,
               title = coalesce(${input.title ?? null}, title), body = coalesce(${input.body ?? null}, body),
               session_id = ${next.sessionId}::uuid, activity_id = ${next.activityId}::uuid, updated_at = now()
        WHERE id = ${campaignId}::uuid`);
    });
    return this.view(campaignId);
  }

  async deleteDraft(user: Principal, campaignId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const current = await this.lock(tx, user, campaignId);
      if (current.status !== 'draft') throw invalidState('Only drafts can be deleted');
      await tx.execute(sql`DELETE FROM campaigns WHERE id = ${campaignId}::uuid`);
    });
  }

  // ------------------------------------------------------------ sending

  /**
   * BR-CMP-3: now, or at a future `scheduledAt`; both answer 202. The club must be active with an
   * active subscription. Sending now queues the fan-out after commit through the outbox.
   */
  async send(user: Principal, campaignId: string, scheduledAt: string | undefined): Promise<CampaignView> {
    if (scheduledAt && Date.parse(scheduledAt) <= Date.now()) {
      throw ProblemException.businessRule('CAMPAIGN_INVALID_STATE', 'Schedule in the future', '`scheduledAt` must be in the future.');
    }
    await this.db.transaction(async (tx) => {
      const current = await this.lock(tx, user, campaignId);
      if (current.status !== 'draft') throw invalidState('Only drafts can be sent');
      await this.requireOperating(user, current.club_id);
      await this.checkTargets(tx, current.club_id, current.type, current.session_id, current.activity_id);
      if (scheduledAt && current.type === 'activity_reminder') {
        const { rows } = await tx.execute<{ before: boolean }>(
          sql`SELECT ${scheduledAt}::timestamptz < starts_at AS before FROM activity_sessions WHERE id = ${current.session_id}::uuid`,
        );
        if (!rows[0]?.before) {
          throw ProblemException.businessRule('INVALID_CAMPAIGN_TARGET', 'Too late for a reminder', 'Schedule a reminder before its session starts.');
        }
      }
      if (scheduledAt) {
        await tx.execute(sql`UPDATE campaigns SET status = 'scheduled', scheduled_at = ${scheduledAt}::timestamptz, updated_at = now() WHERE id = ${campaignId}::uuid`);
      } else {
        await tx.execute(sql`UPDATE campaigns SET status = 'sending', scheduled_at = now(), updated_at = now() WHERE id = ${campaignId}::uuid`);
        await this.outbox.add(tx, { topic: CAMPAIGN_TOPIC, payload: { campaignId }, key: null });
      }
    });
    return this.view(campaignId);
  }

  /** Scheduled only (BR-CMP-4). `cancelled` is final (Q-57). Locked, so it never races the sweep. */
  async cancel(user: Principal, campaignId: string): Promise<CampaignView> {
    await this.db.transaction(async (tx) => {
      const current = await this.lock(tx, user, campaignId);
      if (current.status !== 'scheduled') throw invalidState('Only scheduled campaigns can be cancelled');
      await tx.execute(sql`UPDATE campaigns SET status = 'cancelled', updated_at = now() WHERE id = ${campaignId}::uuid`);
    });
    return this.view(campaignId);
  }

  /** Every minute (with `JOBS_ENABLED`): due scheduled campaigns start sending. */
  @Cron(CronExpression.EVERY_MINUTE)
  async startDue(): Promise<number> {
    try {
      return await this.db.transaction(async (tx) => {
        const { rows } = await tx.execute<{ id: string }>(sql`
          SELECT id FROM campaigns WHERE status = 'scheduled' AND scheduled_at <= now()
          ORDER BY scheduled_at LIMIT 100 FOR UPDATE SKIP LOCKED`);
        for (const row of rows) {
          await tx.execute(sql`UPDATE campaigns SET status = 'sending', updated_at = now() WHERE id = ${row.id}::uuid AND status = 'scheduled'`);
          await this.outbox.add(tx, { topic: CAMPAIGN_TOPIC, payload: { campaignId: row.id }, key: null });
        }
        return rows.length;
      });
    } catch (error) {
      this.logger.error({ msg: 'campaign scheduling sweep failed' }, error instanceof Error ? error.stack : String(error));
      return 0;
    }
  }

  /**
   * The fan-out, idempotent per recipient (`campaign_deliveries`). Each outbox message delivers one
   * batch in one transaction, recorded exactly once through the outbox inbox, and queues the next
   * message in that same transaction while people remain. So each delivery is short, and a
   * redelivered message never notifies anyone twice. Before every batch the conditions are checked
   * again: club active, subscription active, session not cancelled (or, for a reminder, not yet
   * started). Called directly (tests), it runs one batch.
   */
  @OnOutboxMessage(CAMPAIGN_TOPIC, { consumer: 'campaign-fanout', inbox: false })
  async dispatch(payload: { campaignId?: unknown }, context?: OutboxHandlerContext): Promise<void> {
    const campaignId = typeof payload?.campaignId === 'string' ? payload.campaignId : null;
    if (!campaignId) return;
    await this.db.transaction(async (tx) => {
      const work = () => this.deliverBatch(tx, campaignId);
      if (context) await context.processInTransaction(tx, work);
      else await work();
    });
  }

  private async deliverBatch(tx: Transaction, campaignId: string): Promise<void> {
    const { rows } = await tx.execute<CampaignRow & { club_ok: boolean; paid: boolean; session_ok: boolean }>(sql`
      SELECT ${COLUMNS}, (k.status = 'active' AND k.deleted_at IS NULL) AS club_ok,
             EXISTS (SELECT 1 FROM club_subscriptions cs WHERE cs.club_id = c.club_id AND cs.status = 'active') AS paid,
             (c.session_id IS NULL OR EXISTS (SELECT 1 FROM activity_sessions s WHERE s.id = c.session_id AND s.status <> 'cancelled'
               AND (c.type <> 'activity_reminder' OR s.starts_at > now()))) AS session_ok
      FROM campaigns c JOIN clubs k ON k.id = c.club_id WHERE c.id = ${campaignId}::uuid FOR UPDATE OF c`);
    const campaign = rows[0];
    if (!campaign || campaign.status !== 'sending') return;
    const failure = !campaign.club_ok
      ? 'The club is suspended.'
      : !campaign.paid
        ? 'The club has no active subscription.'
        : !campaign.session_ok
          ? 'The session was cancelled or has already started.'
          : null;
    if (failure) {
      // People reached by earlier batches keep their notification; `recipient_count` says how many (Q-57).
      await tx.execute(sql`UPDATE campaigns SET status = 'failed', failure_reason = ${failure}, updated_at = now() WHERE id = ${campaignId}::uuid`);
      return;
    }
    const batch = this.config.env.CAMPAIGN_FANOUT_BATCH;
    const audience = audienceSql({ clubId: campaign.club_id, type: campaign.type, audience: campaign.audience, sessionId: campaign.session_id });
    const { rows: reached } = await tx.execute<{ user_id: string }>(sql`
      INSERT INTO campaign_deliveries (campaign_id, user_id)
      SELECT ${campaignId}::uuid, a.user_id FROM (${audience}) a
      WHERE NOT EXISTS (SELECT 1 FROM campaign_deliveries d WHERE d.campaign_id = ${campaignId}::uuid AND d.user_id = a.user_id)
      ORDER BY a.user_id LIMIT ${batch}
      ON CONFLICT DO NOTHING
      RETURNING user_id`);
    if (reached.length > 0) {
      const ids = reached.map((r) => r.user_id);
      const data: Record<string, string> = { campaignId, clubId: campaign.club_id };
      if (campaign.activity_id) data.activityId = campaign.activity_id;
      if (campaign.session_id) data.sessionId = campaign.session_id;
      await this.notifications.toUsers(tx, ids, { type: 'campaign', title: campaign.title, body: campaign.body, data }, null);
      await tx.execute(sql`
        UPDATE campaign_deliveries d SET notification_id = n.id FROM notifications n
        WHERE d.campaign_id = ${campaignId}::uuid AND d.notification_id IS NULL AND n.recipient_user_id = d.user_id
          AND n.type = 'campaign' AND n.data->>'campaignId' = ${campaignId}`);
      await tx.execute(sql`UPDATE campaigns SET recipient_count = recipient_count + ${ids.length}, updated_at = now() WHERE id = ${campaignId}::uuid`);
    }
    if (reached.length < batch) {
      await tx.execute(sql`UPDATE campaigns SET status = 'sent', sent_at = now(), updated_at = now() WHERE id = ${campaignId}::uuid`);
    } else {
      await this.outbox.add(tx, { topic: CAMPAIGN_TOPIC, payload: { campaignId }, key: null });
    }
  }

  // ------------------------------------------------------------ helpers

  /** BR-CMP-1 and BR-CLB-9: `campaigns.manage`, an active club and an active subscription. */
  private async requireOperating(user: Principal, clubId: string): Promise<void> {
    const { club } = await this.clubAccess.require(user, clubId, 'campaigns.manage');
    if (club.status !== 'active') {
      throw ProblemException.businessRule('CAMPAIGN_INVALID_STATE', 'Club suspended', 'A suspended club cannot send campaigns (BR-CLB-9).');
    }
    const { rows } = await this.db.execute(sql`SELECT 1 FROM club_subscriptions WHERE club_id = ${clubId}::uuid AND status = 'active'`);
    if (rows.length === 0) throw subscriptionRequired();
  }

  /** The session and activity must be the club's; a session must not be cancelled, and a reminder's must be ahead. */
  private async checkTargets(executor: DbExecutor, clubId: string, type: CampaignType, sessionId: string | null, activityId: string | null): Promise<void> {
    const bad = (detail: string) => ProblemException.businessRule('INVALID_CAMPAIGN_TARGET', 'Unknown session or activity', detail);
    if (sessionId) {
      const { rows } = await executor.execute<{ status: string; ahead: boolean }>(sql`
        SELECT s.status, s.starts_at > now() AS ahead FROM activity_sessions s JOIN activities a ON a.id = s.activity_id
        WHERE s.id = ${sessionId}::uuid AND a.club_id = ${clubId}::uuid`);
      const session = rows[0];
      if (!session) throw bad('Use a session of this club.');
      if (session.status === 'cancelled') throw bad('The session was cancelled.');
      if (type === 'activity_reminder' && !session.ahead) throw bad('A reminder needs a session that has not started yet.');
    }
    if (activityId) {
      const { rows } = await executor.execute(sql`SELECT 1 FROM activities WHERE id = ${activityId}::uuid AND club_id = ${clubId}::uuid`);
      if (rows.length === 0) throw bad('Use an activity of this club.');
    }
  }

  /** Staff of the campaign's club with `campaigns.manage`; anyone else gets 404. */
  private async access(user: Principal, campaignId: string): Promise<string> {
    const { rows } = await this.db.execute<{ club_id: string }>(sql`SELECT club_id FROM campaigns WHERE id = ${campaignId}::uuid`);
    const clubId = rows[0]?.club_id;
    if (!clubId) throw ProblemException.notFound('No such campaign.');
    const staff = await this.clubAccess.membership(clubId, user.id);
    if (!staff) throw ProblemException.notFound('No such campaign.');
    await this.clubAccess.require(user, clubId, 'campaigns.manage');
    return clubId;
  }

  private async lock(tx: Transaction, user: Principal, campaignId: string): Promise<CampaignRow> {
    await this.access(user, campaignId);
    const { rows } = await tx.execute<CampaignRow>(sql`SELECT ${COLUMNS} FROM campaigns c WHERE c.id = ${campaignId}::uuid FOR UPDATE`);
    if (!rows[0]) throw ProblemException.notFound('No such campaign.');
    return rows[0];
  }

  private async view(campaignId: string): Promise<CampaignView> {
    const { rows } = await this.db.execute<CampaignRow>(sql`SELECT ${COLUMNS} FROM campaigns c WHERE c.id = ${campaignId}::uuid`);
    return toView(rows[0]!);
  }

  private async page(where: SQL[], query: CampaignsQuery, scope: Record<string, unknown>): Promise<CampaignPage> {
    const conditions = [...where];
    if (query.status) conditions.push(sql`c.status = ${query.status}::campaign_status`);
    if (query.cursor) {
      const after = this.cursors.decode<{ at: string; id: string }>(query.cursor, scope);
      conditions.push(sql`(c.created_at, c.id) < (${after.at}::timestamptz, ${after.id}::uuid)`);
    }
    const { rows } = await this.db.execute<CampaignRow>(sql`
      SELECT ${COLUMNS} FROM campaigns c ${conditions.length ? sql`WHERE ${sql.join(conditions, sql` AND `)}` : sql``}
      ORDER BY c.created_at DESC, c.id DESC LIMIT ${query.limit + 1}`);
    const hasMore = rows.length > query.limit;
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return { data: page.map(toView), page: { hasMore, nextCursor: hasMore && last ? this.cursors.encode({ at: last.at, id: last.id }, scope) : null } };
  }
}

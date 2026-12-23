import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, isNull, sql, type SQL } from 'drizzle-orm';
import type {
  AdminSubscriptionPage,
  AdminSubscriptionQuery,
  SetSubscriptionRequest,
  SubscriptionView,
} from '@hobbi/validation';
import { AuditLogService } from '../../common/audit/audit-log.service.js';
import { ProblemException } from '../../common/http/problem.exception.js';
import { Cursors } from '../../common/pagination/cursor.js';
import { DRIZZLE, type Database } from '../../database/database.module.js';
import { clubs, clubSubscriptions } from '../../database/schema/index.js';
import type { Principal } from '../auth/principal.js';
import { ClubAccess } from './club-access.service.js';
import { toSubscriptionView } from './subscription-view.js';

/**
 * Subscription status only (Q-07): no provider yet, so admins set it and every change is audited.
 * Independent of verification (BR-CLB-5). Nothing is gated on it until publishing exists (M4).
 */
@Injectable()
export class SubscriptionsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly access: ClubAccess,
    private readonly audit: AuditLogService,
    private readonly cursors: Cursors,
  ) {}

  async get(user: Principal, clubId: string): Promise<SubscriptionView> {
    await this.access.require(user, clubId, 'owner');
    return toSubscriptionView(await this.row(clubId));
  }

  async setStatus(admin: Principal, clubId: string, input: SetSubscriptionRequest, requestId?: string): Promise<SubscriptionView> {
    const club = await this.access.findClub(clubId);
    if (!club) throw ProblemException.notFound('No such club.');
    await this.db.transaction(async (tx) => {
      const [before] = await tx.select().from(clubSubscriptions).where(eq(clubSubscriptions.clubId, clubId)).for('update');
      const values = {
        status: input.status,
        ...(input.currentPeriodEnd !== undefined ? { currentPeriodEnd: input.currentPeriodEnd ? new Date(input.currentPeriodEnd) : null } : {}),
        ...(input.cancelAtPeriodEnd !== undefined ? { cancelAtPeriodEnd: input.cancelAtPeriodEnd } : {}),
        updatedBy: admin.id,
        updatedAt: sql`now()`,
      };
      await tx
        .insert(clubSubscriptions)
        .values({ clubId, ...values })
        .onConflictDoUpdate({ target: clubSubscriptions.clubId, set: values });
      await this.audit.record(tx, {
        actor: admin,
        action: 'subscription.status.set',
        targetType: 'club',
        targetId: clubId,
        clubId,
        metadata: { from: before?.status ?? null, to: input.status, note: input.note },
        requestId,
      });
    });
    return toSubscriptionView(await this.row(clubId));
  }

  async listAll(query: AdminSubscriptionQuery): Promise<AdminSubscriptionPage> {
    const scope = { status: query.status ?? null };
    const conditions: SQL[] = [isNull(clubs.deletedAt)];
    if (query.status) conditions.push(eq(clubSubscriptions.status, query.status));
    if (query.cursor) {
      const after = this.cursors.decode<{ createdAt: string; id: string }>(query.cursor, scope);
      conditions.push(sql`(${clubs.createdAt}, ${clubs.id}) > (${after.createdAt}::timestamptz, ${after.id}::uuid)`);
    }
    const rows = await this.db
      .select({ subscription: clubSubscriptions, clubId: clubs.id, slug: clubs.slug, name: clubs.name, createdAtExact: sql<string>`${clubs.createdAt}::text` })
      .from(clubSubscriptions)
      .innerJoin(clubs, eq(clubs.id, clubSubscriptions.clubId))
      .where(and(...conditions))
      .orderBy(asc(clubs.createdAt), asc(clubs.id))
      .limit(query.limit + 1);
    const hasMore = rows.length > query.limit;
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      data: page.map((row) => ({ ...toSubscriptionView(row.subscription), club: { id: row.clubId, slug: row.slug, name: row.name } })),
      page: { hasMore, nextCursor: hasMore && last ? this.cursors.encode({ createdAt: last.createdAtExact, id: last.clubId }, scope) : null },
    };
  }

  private async row(clubId: string) {
    const [row] = await this.db.select().from(clubSubscriptions).where(eq(clubSubscriptions.clubId, clubId)).limit(1);
    if (!row) throw ProblemException.notFound('No subscription record.');
    return row;
  }
}

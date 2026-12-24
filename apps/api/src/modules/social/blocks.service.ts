import { Global, Inject, Injectable, Module } from '@nestjs/common';
import { and, desc, eq, or, sql, type SQL } from 'drizzle-orm';
import type { BlockedPage, PageQuery } from '@hobbi/validation';
import { ProblemException } from '../../common/http/problem.exception.js';
import { Cursors } from '../../common/pagination/cursor.js';
import { DRIZZLE, type Database, type DbExecutor, type Transaction } from '../../database/database.module.js';
import { userBlocks, userFollows, userProfiles, users } from '../../database/schema/index.js';
import type { Principal } from '../auth/principal.js';

/**
 * SQL condition: the person `userId` is shown to `viewerId`. They are an active explorer, and
 * neither has blocked the other (BR-SAF-1). Every person in every M7 list, count and lookup goes
 * through this one condition, so a blocked pair looks the same everywhere: as if absent.
 */
export function visiblePerson(userId: SQL, viewerId: string): SQL {
  // Parenthesized, so the fragment stays one condition under NOT or OR.
  return sql`(EXISTS (
    SELECT 1 FROM users vu WHERE vu.id = ${userId} AND vu.account_type = 'explorer' AND vu.status = 'active'
  ) AND NOT EXISTS (
    SELECT 1 FROM user_blocks vb
    WHERE (vb.blocker_id = ${viewerId}::uuid AND vb.blocked_id = ${userId})
       OR (vb.blocker_id = ${userId} AND vb.blocked_id = ${viewerId}::uuid)
  ))`;
}

/**
 * Serializes follow and block changes for one pair of users (whichever order they come in), so a
 * follow cannot commit across a block that is being written. Transaction-scoped, which the
 * transaction-mode pooler allows (D-006).
 */
export async function lockPair(tx: Transaction, a: string, b: string): Promise<void> {
  const [low, high] = a < b ? [a, b] : [b, a];
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`pair:${low}:${high}`}))`);
}

/** Blocks (BR-SAF-1): only users are blocked, never clubs (Q-13). */
@Injectable()
export class BlocksService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly cursors: Cursors,
  ) {}

  /** True when either user blocked the other. */
  async blockedEitherWay(a: string, b: string, executor: DbExecutor = this.db): Promise<boolean> {
    if (a === b) return false;
    const [row] = await executor
      .select({ one: sql<number>`1` })
      .from(userBlocks)
      .where(or(and(eq(userBlocks.blockerId, a), eq(userBlocks.blockedId, b)), and(eq(userBlocks.blockerId, b), eq(userBlocks.blockedId, a))))
      .limit(1);
    return Boolean(row);
  }

  /**
   * Idempotent. Works on any existing, non-admin account (explorer or club account), whatever the
   * other side did, and answers the same either way, so a block reveals nothing. Follows end in
   * both directions; unblocking later does not restore them.
   */
  async block(user: Principal, targetId: string): Promise<void> {
    if (targetId === user.id) throw ProblemException.businessRule('CANNOT_BLOCK_SELF', 'You cannot block yourself');
    await this.db.transaction(async (tx) => {
      await lockPair(tx, user.id, targetId);
      const [target] = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.id, targetId), sql`${users.status} <> 'deleted'`, sql`${users.accountType} <> 'admin'`));
      if (!target) throw ProblemException.notFound('No such user.');
      await tx.insert(userBlocks).values({ blockerId: user.id, blockedId: targetId }).onConflictDoNothing();
      await tx
        .delete(userFollows)
        .where(
          or(
            and(eq(userFollows.followerId, user.id), eq(userFollows.followeeId, targetId)),
            and(eq(userFollows.followerId, targetId), eq(userFollows.followeeId, user.id)),
          ),
        );
    });
  }

  /** Idempotent; follows are not restored. */
  async unblock(user: Principal, targetId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await lockPair(tx, user.id, targetId);
      await tx.delete(userBlocks).where(and(eq(userBlocks.blockerId, user.id), eq(userBlocks.blockedId, targetId)));
    });
  }

  /** Whom the caller blocked, newest first (their names only: this is the caller's own list). */
  async list(user: Principal, query: PageQuery): Promise<BlockedPage> {
    const scope = { user: user.id };
    const conditions: SQL[] = [eq(userBlocks.blockerId, user.id)];
    if (query.cursor) {
      const after = this.cursors.decode<{ at: string; id: string }>(query.cursor, scope);
      conditions.push(sql`(${userBlocks.createdAt}, ${userBlocks.blockedId}) < (${after.at}::timestamptz, ${after.id}::uuid)`);
    }
    const rows = await this.db
      .select({
        id: userBlocks.blockedId,
        at: sql<string>`${userBlocks.createdAt}::text`,
        blockedAt: userBlocks.createdAt,
        displayName: userProfiles.displayName,
        username: userProfiles.username,
      })
      .from(userBlocks)
      .leftJoin(userProfiles, eq(userProfiles.userId, userBlocks.blockedId))
      .where(and(...conditions))
      .orderBy(desc(userBlocks.createdAt), desc(userBlocks.blockedId))
      .limit(query.limit + 1);
    const hasMore = rows.length > query.limit;
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      data: page.map((r) => ({ id: r.id, displayName: r.displayName ?? 'Deleted user', username: r.username, blockedAt: r.blockedAt.toISOString() })),
      page: { hasMore, nextCursor: hasMore && last ? this.cursors.encode({ at: last.at, id: last.id }, scope) : null },
    };
  }
}

@Global()
@Module({ providers: [BlocksService], exports: [BlocksService] })
export class BlocksModule {}

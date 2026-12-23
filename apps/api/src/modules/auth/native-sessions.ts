import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gt, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import { DRIZZLE, type Database } from '../../database/database.module.js';
import { authRefreshTokenFamilies } from '../../database/schema/index.js';

export interface NativeSessionRow {
  handle: string;
  createdAt: Date;
  lastUsedAt: Date | null;
  expiresAt: Date;
  userAgent: string | null;
}

/**
 * Native sign-ins are refresh-token families. Each carries an opaque handle, issued as the
 * `sid` claim, so "your sessions" can list and revoke them and access tokens stop working as soon
 * as their family is revoked.
 */
@Injectable()
export class NativeSessions {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  static newHandle(): string {
    return randomBytes(16).toString('base64url');
  }

  async isLive(handle: string, userId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ familyId: authRefreshTokenFamilies.familyId })
      .from(authRefreshTokenFamilies)
      .where(
        and(
          eq(authRefreshTokenFamilies.sessionHandle, handle),
          eq(authRefreshTokenFamilies.userId, userId),
          isNull(authRefreshTokenFamilies.revokedAt),
          gt(authRefreshTokenFamilies.familyExpiresAt, sql`now()`),
        ),
      )
      .limit(1);
    return Boolean(row);
  }

  async describe(handle: string, userAgent: string | undefined): Promise<void> {
    if (!userAgent) return;
    await this.db
      .update(authRefreshTokenFamilies)
      .set({ userAgent: userAgent.slice(0, 256) })
      .where(eq(authRefreshTokenFamilies.sessionHandle, handle));
  }

  async list(userId: string): Promise<NativeSessionRow[]> {
    const rows = await this.db
      .select({
        handle: authRefreshTokenFamilies.sessionHandle,
        createdAt: authRefreshTokenFamilies.createdAt,
        lastUsedAt: authRefreshTokenFamilies.lastUsedAt,
        expiresAt: authRefreshTokenFamilies.familyExpiresAt,
        userAgent: authRefreshTokenFamilies.userAgent,
      })
      .from(authRefreshTokenFamilies)
      .where(
        and(
          eq(authRefreshTokenFamilies.userId, userId),
          isNull(authRefreshTokenFamilies.revokedAt),
          isNotNull(authRefreshTokenFamilies.sessionHandle),
          gt(authRefreshTokenFamilies.familyExpiresAt, sql`now()`),
        ),
      );
    return rows.map((row) => ({ ...row, handle: row.handle!, expiresAt: row.expiresAt! }));
  }

  /** Revokes one of the user's native sessions. `false` when it is not theirs or already gone. */
  async revoke(userId: string, handle: string): Promise<boolean> {
    const updated = await this.db
      .update(authRefreshTokenFamilies)
      .set({ revokedAt: sql`now()` })
      .where(
        and(
          eq(authRefreshTokenFamilies.userId, userId),
          eq(authRefreshTokenFamilies.sessionHandle, handle),
          isNull(authRefreshTokenFamilies.revokedAt),
        ),
      )
      .returning({ familyId: authRefreshTokenFamilies.familyId });
    return updated.length > 0;
  }

  /** Revokes every native session of the user except `keepHandle` (if given). */
  async revokeAllExcept(userId: string, keepHandle?: string): Promise<void> {
    await this.db
      .update(authRefreshTokenFamilies)
      .set({ revokedAt: sql`now()` })
      .where(
        and(
          eq(authRefreshTokenFamilies.userId, userId),
          isNull(authRefreshTokenFamilies.revokedAt),
          keepHandle
            ? or(isNull(authRefreshTokenFamilies.sessionHandle), ne(authRefreshTokenFamilies.sessionHandle, keepHandle))
            : undefined,
        ),
      );
  }
}

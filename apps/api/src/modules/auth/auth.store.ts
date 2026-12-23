import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  AuthenticationStorage,
  type EmailTokenPurpose,
  type EmailTokenRecord,
  type EmailTokenStore,
  type RefreshTokenRecord,
  type RefreshTokenStore,
  type SessionRecord,
  type SessionStore,
} from '@nestjs/authentication';
import { and, eq, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm';
import { DRIZZLE, type Database } from '../../database/database.module.js';
import {
  authEmailTokens,
  authRefreshTokenFamilies,
  authRefreshTokens,
  authSessions,
} from '../../database/schema/index.js';
import { PrincipalLoader } from './principal.js';

/** Pending email tokens kept per user and purpose (abuse bound); the ones expiring first go past it. */
export const MAX_PENDING_EMAIL_TOKENS_PER_USER = 10;
/** Store-wide bound on pending email tokens, as the store contract expects. */
export const MAX_PENDING_EMAIL_TOKENS = 100_000;

export interface AuthStoreOptions {
  maxPendingEmailTokens?: number;
}

/** The contracts must return absent optional fields as `undefined`, never `null`. */
export const AUTH_STORE_OPTIONS = Symbol('AUTH_STORE_OPTIONS');

const opt = <T>(value: T | null): T | undefined => (value === null ? undefined : value);

/**
 * PostgreSQL storage for `@nestjs/authentication` (D-002): sessions, refresh tokens and emailed
 * tokens. Every rule the contracts state as "one conditional write" is a single SQL statement,
 * verified by the package's contract suite (`auth.store.int-spec.ts`), concurrency cases included.
 */
@Injectable()
export class DrizzleAuthenticationStore implements SessionStore, RefreshTokenStore, EmailTokenStore {
  private readonly maxPendingEmailTokens: number;

  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly principals: PrincipalLoader,
    @Optional() storage?: AuthenticationStorage,
    @Optional() @Inject(AUTH_STORE_OPTIONS) options?: AuthStoreOptions,
  ) {
    this.maxPendingEmailTokens = options?.maxPendingEmailTokens ?? MAX_PENDING_EMAIL_TOKENS;
    storage?.registerSource({ sessions: this, refreshTokens: this, emailTokens: this });
  }

  // ---------------------------------------------------------------- sessions

  async getSession(id: string): Promise<SessionRecord | undefined> {
    const [row] = await this.db.select().from(authSessions).where(eq(authSessions.id, id)).limit(1);
    if (!row) return undefined;
    const record = this.toSession(row);
    // Hand the user to SessionCookieProvider.validate(): one more read, joined fresh every time.
    record.extra = { user: await this.principals.byId(row.userId) };
    return record;
  }

  async createSession(record: SessionRecord): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.insert(authSessions).values({
        id: record.id,
        userId: record.userId,
        createdAt: record.createdAt,
        expiresAt: record.expiresAt,
        lastActiveAt: record.lastActiveAt,
        mfa: record.mfa ?? null,
        metadata: record.metadata ?? null,
      });
      // Keep the table bounded: drop this user's sessions that have passed their absolute expiry.
      await tx
        .delete(authSessions)
        .where(and(eq(authSessions.userId, record.userId), lte(authSessions.expiresAt, record.createdAt)));
    });
  }

  async touchSession(id: string, lastActiveAt: Date): Promise<void> {
    await this.db
      .update(authSessions)
      .set({ lastActiveAt })
      .where(and(eq(authSessions.id, id), lt(authSessions.lastActiveAt, lastActiveAt)));
  }

  async deleteSession(id: string): Promise<boolean> {
    const deleted = await this.db.delete(authSessions).where(eq(authSessions.id, id)).returning({ id: authSessions.id });
    return deleted.length > 0;
  }

  async listUserSessions(userId: string): Promise<SessionRecord[]> {
    const rows = await this.db.select().from(authSessions).where(eq(authSessions.userId, userId));
    return rows.map((row) => this.toSession(row));
  }

  async deleteUserSessions(userId: string): Promise<void> {
    await this.db.delete(authSessions).where(eq(authSessions.userId, userId));
  }

  private toSession(row: typeof authSessions.$inferSelect): SessionRecord {
    const record: SessionRecord = {
      id: row.id,
      userId: row.userId,
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
      lastActiveAt: row.lastActiveAt,
    };
    if (row.mfa !== null) record.mfa = row.mfa as SessionRecord['mfa'];
    if (row.metadata !== null) record.metadata = row.metadata;
    return record;
  }

  // ---------------------------------------------------------- refresh tokens

  async getRefreshToken(id: string): Promise<RefreshTokenRecord | undefined> {
    const [row] = await this.db.select().from(authRefreshTokens).where(eq(authRefreshTokens.id, id)).limit(1);
    return row ? this.toRefreshToken(row) : undefined;
  }

  async saveRefreshToken(record: RefreshTokenRecord): Promise<void> {
    const sessionHandle = typeof record.claims?.sid === 'string' ? record.claims.sid : null;
    await this.db.transaction(async (tx) => {
      await tx
        .insert(authRefreshTokenFamilies)
        .values({
          familyId: record.familyId,
          userId: record.userId,
          sessionHandle,
          createdAt: record.createdAt,
          lastUsedAt: record.createdAt,
          familyExpiresAt: record.familyExpiresAt,
        })
        .onConflictDoUpdate({
          target: authRefreshTokenFamilies.familyId,
          set: {
            userId: sql`coalesce(${authRefreshTokenFamilies.userId}, excluded.user_id)`,
            sessionHandle: sql`coalesce(${authRefreshTokenFamilies.sessionHandle}, excluded.session_handle)`,
            familyExpiresAt: sql`coalesce(${authRefreshTokenFamilies.familyExpiresAt}, excluded.family_expires_at)`,
            lastUsedAt: sql`excluded.last_used_at`,
          },
        });
      await tx.insert(authRefreshTokens).values({
        id: record.id,
        familyId: record.familyId,
        userId: record.userId,
        createdAt: record.createdAt,
        expiresAt: record.expiresAt,
        familyExpiresAt: record.familyExpiresAt,
        usedAt: record.usedAt ?? null,
        claims: record.claims ?? null,
      });
      // Bounded store: families past their absolute lifetime go, with their revocation marker.
      const expired = await tx
        .delete(authRefreshTokens)
        .where(lte(authRefreshTokens.familyExpiresAt, record.createdAt))
        .returning({ familyId: authRefreshTokens.familyId });
      const familyIds = [...new Set(expired.map((row) => row.familyId))].filter((id) => id !== record.familyId);
      if (familyIds.length > 0) {
        await tx.delete(authRefreshTokenFamilies).where(inArray(authRefreshTokenFamilies.familyId, familyIds));
      }
    });
  }

  async markRefreshTokenUsed(id: string, at: Date): Promise<boolean> {
    const updated = await this.db
      .update(authRefreshTokens)
      .set({ usedAt: at })
      .where(and(eq(authRefreshTokens.id, id), isNull(authRefreshTokens.usedAt)))
      .returning({ id: authRefreshTokens.id });
    return updated.length > 0;
  }

  async revokeRefreshTokenFamily(familyId: string): Promise<void> {
    // An upsert, so a revocation recorded before the family's first token still applies to it.
    await this.db
      .insert(authRefreshTokenFamilies)
      .values({ familyId, revokedAt: sql`now()` })
      .onConflictDoUpdate({
        target: authRefreshTokenFamilies.familyId,
        set: { revokedAt: sql`coalesce(${authRefreshTokenFamilies.revokedAt}, now())` },
      });
  }

  async isRefreshTokenFamilyRevoked(familyId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ revokedAt: authRefreshTokenFamilies.revokedAt })
      .from(authRefreshTokenFamilies)
      .where(eq(authRefreshTokenFamilies.familyId, familyId))
      .limit(1);
    return Boolean(row?.revokedAt);
  }

  async revokeUserRefreshTokens(userId: string): Promise<void> {
    await this.db
      .update(authRefreshTokenFamilies)
      .set({ revokedAt: sql`coalesce(${authRefreshTokenFamilies.revokedAt}, now())` })
      .where(
        or(
          eq(authRefreshTokenFamilies.userId, userId),
          inArray(
            authRefreshTokenFamilies.familyId,
            this.db
              .selectDistinct({ familyId: authRefreshTokens.familyId })
              .from(authRefreshTokens)
              .where(eq(authRefreshTokens.userId, userId)),
          ),
        ),
      );
  }

  private toRefreshToken(row: typeof authRefreshTokens.$inferSelect): RefreshTokenRecord {
    const record: RefreshTokenRecord = {
      id: row.id,
      familyId: row.familyId,
      userId: row.userId,
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
      familyExpiresAt: row.familyExpiresAt,
    };
    const usedAt = opt(row.usedAt);
    if (usedAt) record.usedAt = usedAt;
    if (row.claims !== null) record.claims = row.claims;
    return record;
  }

  // ------------------------------------------------------------ email tokens

  async saveEmailToken(record: EmailTokenRecord): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.insert(authEmailTokens).values({
        id: record.id,
        purpose: record.purpose,
        userId: record.userId,
        email: record.email,
        fingerprint: record.fingerprint ?? null,
        createdAt: record.createdAt,
        expiresAt: record.expiresAt,
      });
      await tx.delete(authEmailTokens).where(lte(authEmailTokens.expiresAt, record.createdAt));
      // Caps, per user and purpose and store-wide: past them, the tokens that expire first go.
      await tx.execute(sql`
        DELETE FROM ${authEmailTokens}
        WHERE ${authEmailTokens.id} IN (
          SELECT ${authEmailTokens.id} FROM ${authEmailTokens}
          WHERE ${authEmailTokens.userId} = ${record.userId} AND ${authEmailTokens.purpose} = ${record.purpose}
          ORDER BY ${authEmailTokens.expiresAt} DESC, ${authEmailTokens.createdAt} DESC
          OFFSET ${MAX_PENDING_EMAIL_TOKENS_PER_USER}
        )`);
      await tx.execute(sql`
        DELETE FROM ${authEmailTokens}
        WHERE ${authEmailTokens.id} IN (
          SELECT ${authEmailTokens.id} FROM ${authEmailTokens}
          ORDER BY ${authEmailTokens.expiresAt} DESC, ${authEmailTokens.createdAt} DESC
          OFFSET ${this.maxPendingEmailTokens}
        )`);
    });
  }

  async consumeEmailToken(id: string, purpose: EmailTokenPurpose): Promise<EmailTokenRecord | undefined> {
    const [row] = await this.db
      .delete(authEmailTokens)
      .where(and(eq(authEmailTokens.id, id), eq(authEmailTokens.purpose, purpose)))
      .returning();
    if (!row) return undefined;
    const record: EmailTokenRecord = {
      id: row.id,
      purpose: row.purpose,
      userId: row.userId,
      email: row.email,
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
    };
    if (row.fingerprint !== null) record.fingerprint = row.fingerprint;
    return record;
  }

  async deleteUserEmailTokens(userId: string, purpose: EmailTokenPurpose): Promise<void> {
    await this.db
      .delete(authEmailTokens)
      .where(and(eq(authEmailTokens.userId, userId), eq(authEmailTokens.purpose, purpose)));
  }
}

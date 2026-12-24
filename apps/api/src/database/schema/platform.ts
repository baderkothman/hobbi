import { index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { users } from './identity.js';

/**
 * Append-only record of administrative actions (BR-ADM-2), written in the same transaction as the
 * action itself. In production the runtime role gets no UPDATE or DELETE on it (DEPLOYMENT.md).
 */
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid().primaryKey().defaultRandom(),
    actorUserId: uuid().references(() => users.id, { onDelete: 'set null' }),
    actorRole: text().notNull(),
    action: text().notNull(),
    targetType: text().notNull(),
    targetId: uuid(),
    clubId: uuid(),
    /** Redacted context only: ids and reasons, never credentials or document contents. */
    metadata: jsonb().$type<Record<string, unknown>>(),
    requestId: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('audit_logs_created_idx').on(t.createdAt),
    index('audit_logs_actor_idx').on(t.actorUserId, t.createdAt),
    index('audit_logs_target_idx').on(t.targetType, t.targetId),
  ],
);

/**
 * `@nestjs/idempotency` records (D-010): an in-flight lock (`owner` set) or a completed response.
 * Expired rows count as absent and are purged by a sweep. Keys are already scoped per user.
 */
export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    /** SHA-256 (hex) of `key`: keys may be longer than a btree entry allows. */
    keyHash: text().primaryKey(),
    key: text().notNull(),
    owner: text(),
    fingerprint: text().notNull(),
    /** The stored outcome as JSON text (exact round trip; `jsonb` would reorder keys and refuse NUL). */
    response: text(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idempotency_keys_expiry_idx').on(t.expiresAt)],
);

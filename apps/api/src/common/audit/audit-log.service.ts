import { Global, Injectable, Module } from '@nestjs/common';
import type { DbExecutor } from '../../database/database.module.js';
import { auditLogs } from '../../database/schema/index.js';

export interface AuditEntry {
  actor: { id: string; accountType: string };
  /** `<area>.<verb>`, e.g. `moderation.case.approved`. */
  action: string;
  targetType: string;
  targetId: string | null;
  clubId?: string | null;
  /** Ids and reasons only. Never credentials, tokens, document contents or contact details. */
  metadata?: Record<string, unknown>;
  requestId?: string | null;
}

/**
 * Append-only audit trail for administrative actions (BR-ADM-2). Always pass the transaction of
 * the action itself, so the action and its record commit or roll back together.
 */
@Injectable()
export class AuditLogService {
  async record(executor: DbExecutor, entry: AuditEntry): Promise<void> {
    await executor.insert(auditLogs).values({
      actorUserId: entry.actor.id,
      actorRole: entry.actor.accountType,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId,
      clubId: entry.clubId ?? null,
      metadata: entry.metadata ?? null,
      requestId: entry.requestId ?? null,
    });
  }
}

@Global()
@Module({ providers: [AuditLogService], exports: [AuditLogService] })
export class AuditModule {}

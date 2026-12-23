import type { SubscriptionView } from '@hobbi/validation';
import type { clubSubscriptions } from '../../database/schema/index.js';

export function toSubscriptionView(row: typeof clubSubscriptions.$inferSelect): SubscriptionView {
  return {
    status: row.status,
    currentPeriodEnd: row.currentPeriodEnd?.toISOString() ?? null,
    cancelAtPeriodEnd: row.cancelAtPeriodEnd,
    updatedAt: row.updatedAt.toISOString(),
  };
}

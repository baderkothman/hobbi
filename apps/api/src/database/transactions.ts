import type { Database, Transaction } from './database.module.js';
import { isRetryableTransactionError } from './errors.js';

const MAX_ATTEMPTS = 3;

/**
 * Runs `work` in a READ COMMITTED transaction and retries it, at most three times with jittered
 * backoff, when PostgreSQL reports a deadlock or a serialization failure (DATABASE_DESIGN §8).
 * Lock order makes these rare; this is the backstop. `work` must have no side effects outside
 * the transaction, because it may run more than once.
 */
export async function transactionWithRetry<T>(db: Database, work: (tx: Transaction) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.transaction(work);
    } catch (error) {
      if (attempt >= MAX_ATTEMPTS || !isRetryableTransactionError(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 10 * 2 ** attempt + Math.random() * 25));
    }
  }
}

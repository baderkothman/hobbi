import { Global, Logger, Module, type Provider } from '@nestjs/common';
import { OutboxModule, OutboxStorage } from '@nestjs/outbox';
import { fromDrizzle, OutboxSchemaError, PostgresOutboxStore } from '@nestjs/outbox/postgres';
import { AppConfig } from '../../common/config/app-config.module.js';
import { DRIZZLE, type Database } from '../../database/database.module.js';

/** Schema of the outbox tables, created by migration `0008_outbox` (D-017). */
export const OUTBOX_SCHEMA = 'outbox';

/** A delivery failure that retrying cannot fix (a rejected request): dead-lettered at once. */
export class PermanentDeliveryError extends Error {
  override readonly name = 'PermanentDeliveryError';
}

/**
 * Checks the schema at startup. A schema behind the package (a missed migration) stops the boot,
 * as a deploy error must. A database that cannot be reached does not: the API still starts and
 * answers 503 on `/health/ready`, and the store checks again, and retries, on first use.
 */
class StartupTolerantPostgresOutboxStore extends PostgresOutboxStore {
  private readonly bootLogger = new Logger('Outbox');

  override async onModuleInit(): Promise<void> {
    try {
      await super.onModuleInit();
    } catch (error) {
      if (error instanceof OutboxSchemaError) throw error;
      this.bootLogger.error({ msg: 'outbox store not reachable at startup; will retry on first use' }, error instanceof Error ? error.stack : String(error));
    }
  }
}

/**
 * The PostgreSQL store registers itself with `OutboxStorage` when constructed. `migrate: false`:
 * the schema comes from the committed Drizzle migration, and startup fails if it is behind the
 * package (`OutboxSchemaError`). The OpenAPI export, which has no database, runs in memory.
 */
const storeProvider: Provider = {
  provide: PostgresOutboxStore,
  inject: [AppConfig, DRIZZLE, OutboxStorage],
  useFactory: (config: AppConfig, db: Database, storage: OutboxStorage) =>
    config.env.OUTBOX_DRIVER === 'postgres'
      ? new StartupTolerantPostgresOutboxStore({ executor: fromDrizzle(db), schema: OUTBOX_SCHEMA, migrate: false }, storage)
      : null,
};

/**
 * Transactional outbox (D-009, D-017). Producers call `Outbox.add(tx, message)` inside their own
 * Drizzle transaction; after commit the relay hands each message to its `@OnOutboxMessage`
 * handler, with leases (several instances share the work), retries with exponential backoff and
 * jitter for transient failures, and a dead-letter table. The relay polls only when
 * `JOBS_ENABLED`; tests drive it with `OutboxRelay.runOnce()`.
 */
@Global()
@Module({
  imports: [
    OutboxModule.forRootAsync({
      inject: [AppConfig],
      useFactory: ({ env }: AppConfig) => ({
        allowInMemoryStorage: env.OUTBOX_DRIVER === 'memory',
        relay: { enabled: env.JOBS_ENABLED, pollInterval: '2s', batchSize: 50, lease: '60s', concurrency: 4, publishTimeout: '30s' },
        retry: {
          attempts: 8,
          backoff: { delay: '10s', factor: 2, maxDelay: '30m', jitter: 'full' },
          retryIf: (error: unknown) => !(error instanceof PermanentDeliveryError),
        },
      }),
    }),
  ],
  providers: [storeProvider],
  exports: [PostgresOutboxStore],
})
export class AppOutboxModule {}

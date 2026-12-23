import { Global, Inject, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { AppConfig } from '../common/config/app-config.module.js';
import { buildPoolConfig } from './pool-config.js';
import * as schema from './schema/index.js';

export const PG_POOL = Symbol('PG_POOL');
export const DRIZZLE = Symbol('DRIZZLE');

export type Database = NodePgDatabase<typeof schema>;
/** A transaction handle; repositories accept `Database | Transaction` (D-004). */
export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
export type DbExecutor = Database | Transaction;

/**
 * One pg pool per process and a Drizzle instance on top. The pool connects lazily, so creating
 * the app (e.g. for the OpenAPI export) never opens a connection.
 */
@Global()
@Module({
  providers: [
    {
      provide: PG_POOL,
      inject: [AppConfig],
      useFactory: (config: AppConfig) => {
        const pool = new Pool(
          buildPoolConfig({
            url: config.env.DATABASE_URL,
            ssl: config.env.DATABASE_SSL,
            max: config.env.DATABASE_POOL_MAX,
            queryTimeoutMs: config.env.DATABASE_QUERY_TIMEOUT_MS,
          }),
        );
        // An idle client erroring (e.g. the server restarting) must not crash the process.
        pool.on('error', (error) => new Logger('Database').error({ msg: 'idle client error', error: error.message }));
        return pool;
      },
    },
    {
      provide: DRIZZLE,
      inject: [PG_POOL],
      useFactory: (pool: Pool): Database => drizzle({ client: pool, schema, casing: 'snake_case' }),
    },
  ],
  exports: [PG_POOL, DRIZZLE],
})
export class DatabaseModule implements OnApplicationShutdown {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}

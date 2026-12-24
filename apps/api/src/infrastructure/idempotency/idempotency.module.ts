import { Global, Module } from '@nestjs/common';
import { IdempotencyModule } from '@nestjs/idempotency';
import type { Request } from 'express';
import { DrizzleIdempotencyStore } from './drizzle-idempotency.store.js';

/**
 * `Idempotency-Key` support (D-010, API_STANDARDS §11) on the routes marked `@Idempotent()`.
 * Records live in PostgreSQL, so retries are recognised across instances and restarts. Keys are
 * scoped to the signed-in user: two users who pick the same key never see each other's results.
 * Replays carry `Idempotent-Replayed: true`; a key reused for another request is 422
 * `IDEMPOTENCY_KEY_REUSED`, and one still running is 409 `IDEMPOTENCY_KEY_IN_USE`.
 */
@Global()
@Module({
  imports: [
    IdempotencyModule.forRoot({
      ttl: '24h',
      scope: { http: (req: Request & { user?: { id?: string } }) => req.user?.id },
    }),
  ],
  providers: [DrizzleIdempotencyStore],
  exports: [DrizzleIdempotencyStore],
})
export class AppIdempotencyModule {}

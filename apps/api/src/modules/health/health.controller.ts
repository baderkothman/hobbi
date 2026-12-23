import {
  Controller,
  Get,
  Inject,
  Logger,
  Res,
  VERSION_NEUTRAL,
  type BeforeApplicationShutdown,
} from '@nestjs/common';
import { HealthIndicatorService } from '@nestjs/terminus';
import { SkipThrottle } from '@nestjs/throttler';
import { StorageDisk } from '@nestjs/storage';
import { HealthLiveResponse, HealthReadyResponse } from '@hobbi/validation';
import type { Response } from 'express';
import type { Pool } from 'pg';
import { setTimeout as sleep } from 'node:timers/promises';
import { AppConfig } from '../../common/config/app-config.module.js';
import { PG_POOL } from '../../database/database.module.js';
import { ApiEndpoint } from '../../common/swagger/api-endpoint.decorator.js';

// Probes are never rate limited: they come from the platform, often through one proxy address.
@SkipThrottle()
@Controller({ path: 'health', version: VERSION_NEUTRAL })
export class HealthController implements BeforeApplicationShutdown {
  private readonly logger = new Logger(HealthController.name);
  private shuttingDown = false;

  constructor(
    private readonly indicators: HealthIndicatorService,
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly disk: StorageDisk,
    private readonly config: AppConfig,
  ) {}

  @Get('live')
  @ApiEndpoint({
    tag: 'Health',
    operationId: 'health.live',
    summary: 'Liveness probe',
    description:
      'Reports that the process is running and serving HTTP. Checks no dependencies, so a database outage never restarts the API.',
    auth: 'public',
    access: 'Anyone.',
    success: { status: 200, description: 'The process is alive', schema: HealthLiveResponse },
  })
  live(): HealthLiveResponse {
    return { status: 'ok' };
  }

  @Get('ready')
  @ApiEndpoint({
    tag: 'Health',
    operationId: 'health.ready',
    summary: 'Readiness probe',
    description:
      'Checks database connectivity (`SELECT 1`) and storage connectivity (a metadata request against the private bucket), each with a 2-second timeout. Returns 503 when either is down, and as soon as the API begins shutting down. Reports per-component status only, never error details.',
    auth: 'public',
    access: 'Anyone.',
    success: { status: 200, description: 'All dependencies are reachable', schema: HealthReadyResponse },
    errors: {
      503: {
        description: 'A dependency is down, or the API is shutting down: a `HealthReadyResponse` with `status: "error"`',
        schema: HealthReadyResponse,
      },
    },
  })
  async ready(@Res({ passthrough: true }) res: Response): Promise<HealthReadyResponse> {
    const [database, storage] = await Promise.all([
      this.indicators
        .check('database')
        .attempt(async () => {
          await this.pool.query('SELECT 1');
        })
        .withTimeout('2s'),
      this.indicators
        .check('storage')
        .attempt(async ({ signal }) => {
          await this.disk.exists('.health-check', { signal });
        })
        .withTimeout('2s'),
    ]);
    const checks: HealthReadyResponse['checks'] = {
      database: database.database.status === 'up' ? 'up' : 'down',
      storage: storage.storage.status === 'up' ? 'up' : 'down',
    };
    const ok = !this.shuttingDown && checks.database === 'up' && checks.storage === 'up';
    if (!ok) res.status(503);
    return { status: ok ? 'ok' : 'error', checks };
  }

  /** Fail readiness first, then give the load balancer time to stop routing before connections close. */
  async beforeApplicationShutdown(signal?: string): Promise<void> {
    this.shuttingDown = true;
    const graceMs = this.config.env.SHUTDOWN_GRACE_MS;
    if (signal && graceMs > 0) {
      this.logger.log({ msg: 'draining before shutdown', signal, graceMs });
      await sleep(graceMs);
    }
  }
}

import { z } from 'zod';

export const HealthLiveResponse = z
  .object({ status: z.literal('ok') })
  .meta({ id: 'HealthLiveResponse', examples: [{ status: 'ok' }] });
export type HealthLiveResponse = z.infer<typeof HealthLiveResponse>;

const ComponentStatus = z.enum(['up', 'down']);

/** Readiness never exposes error messages or hostnames, only per-component status. */
export const HealthReadyResponse = z
  .object({
    status: z.enum(['ok', 'error']),
    checks: z.object({ database: ComponentStatus, storage: ComponentStatus }),
  })
  .meta({ id: 'HealthReadyResponse', examples: [{ status: 'ok', checks: { database: 'up', storage: 'up' } }] });
export type HealthReadyResponse = z.infer<typeof HealthReadyResponse>;

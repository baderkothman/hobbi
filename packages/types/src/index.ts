/**
 * Hobbi API contract types. `openapi.ts` is generated from `apps/api/openapi.json`
 * (`pnpm openapi:generate`); CI fails when it drifts from the API (`pnpm openapi:check`).
 */
import type { components } from './openapi.js';

export type { components, operations, paths } from './openapi.js';

/** Every named schema in the contract, e.g. `Schema<'ProblemDetails'>`. */
export type Schemas = components['schemas'];
export type Schema<Name extends keyof Schemas> = Schemas[Name];

export type ProblemDetails = Schema<'ProblemDetails'>;
export type ErrorCode = Schema<'ErrorCode'>;

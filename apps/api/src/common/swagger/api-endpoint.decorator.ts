import { applyDecorators, HttpCode, SetMetadata } from '@nestjs/common';
import { Authenticate, Public } from '@nestjs/authentication';
import { ApiBearerAuth, ApiCookieAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ProblemDetails } from '@hobbi/validation';
import type { z } from 'zod';

export const RESPONSE_SCHEMA = Symbol('hobbi:response-schema');

/** The 22 Swagger tags (brief §7). An operation must use exactly one. */
export const API_TAGS = [
  'Authentication',
  'Accounts',
  'Discovery',
  'Activities',
  'Bookings',
  'Waitlists',
  'Attendance',
  'Social',
  'Community',
  'Messaging',
  'Notifications',
  'Reviews',
  'Media',
  'Safety & Reports',
  'Clubs',
  'Verification',
  'Subscriptions',
  'Campaigns',
  'Analytics',
  'Exports',
  'Administration',
  'Health',
] as const;
export type ApiTag = (typeof API_TAGS)[number];

export const SECURITY_BEARER = 'bearer';
export const SECURITY_COOKIE = 'session';

const ERROR_DESCRIPTIONS: Record<number, string> = {
  400: 'Validation failed (`VALIDATION_FAILED`) or malformed request',
  401: 'Missing, expired or revoked credentials (`UNAUTHENTICATED`)',
  403: 'Not permitted, or a cross-origin cookie request (`FORBIDDEN`, `CSRF_REJECTED`)',
  404: 'Not found, or not visible to the caller (`NOT_FOUND`)',
  409: 'Conflicts with the current state',
  413: 'Request body too large',
  422: 'A business rule rejected the request',
  429: 'Rate limited (`RATE_LIMITED`); see `Retry-After`',
  500: 'Unexpected error (`INTERNAL_ERROR`)',
  503: 'A dependency is unavailable (`SERVICE_UNAVAILABLE`)',
};

export interface ApiEndpointOptions {
  tag: ApiTag;
  /** Stable, unique `<area>.<verbNoun>` id from FEATURE_ENDPOINT_MATRIX.md. */
  operationId: `${string}.${string}`;
  summary: string;
  /** Purpose and business rules. Access and ownership are appended from `access`. */
  description: string;
  auth: 'public' | 'required' | 'optional';
  /** Roles/permissions and ownership rules, as in RBAC_MATRIX.md. */
  access: string;
  success: {
    status: 200 | 201 | 202 | 204;
    description: string;
    /** Zod output schema: documents the response and strips unlisted fields at runtime. */
    schema?: z.ZodType;
    /** A non-JSON body (the handler returns a string), documented with its media type and an example. */
    text?: { contentType: string; example: string };
  };
  /**
   * Accepts an `Idempotency-Key` header (API_STANDARDS §11). Documents the header and its errors;
   * the handler also needs `@Idempotent()`.
   */
  idempotencyKey?: boolean;
  /**
   * Operation-specific error statuses with their codes, e.g. `{ 409: 'EMAIL_TAKEN …' }`. Errors are
   * problem details; give `{ description, schema }` only for a status whose body is something else
   * (readiness returns its component status on 503).
   */
  errors?: Partial<Record<number, string | { description: string; schema: z.ZodType }>>;
}

/**
 * The one way to declare an endpoint: operationId, tag, docs, auth, success schema and the
 * standard error responses. The Swagger completeness test (API_STANDARDS §13) relies on it.
 */
export function ApiEndpoint(options: ApiEndpointOptions): MethodDecorator & ClassDecorator {
  const { success } = options;
  const errorStatuses = new Map<number, { description: string; schema: z.ZodType }>();
  const addError = (status: number, description?: string, schema: z.ZodType = ProblemDetails) =>
    errorStatuses.set(status, { description: description ?? ERROR_DESCRIPTIONS[status] ?? 'Error', schema });

  addError(400);
  if (options.auth === 'required') {
    addError(401);
    addError(403);
  } else if (options.auth === 'optional') {
    addError(401, 'Credentials were sent but are invalid, expired or revoked (`UNAUTHENTICATED`); omit them to call anonymously');
    // Signed-in accounts awaiting deletion are limited to a few routes (BR-ACC-8), public ones included.
    addError(403, 'The signed-in account is awaiting deletion and restricted to its account routes (BR-ACC-8); call anonymously instead');
  }
  addError(429);
  addError(500);
  const errors = { ...options.errors };
  if (options.idempotencyKey) {
    const join = (status: number, text: string) => {
      const existing = errors[status];
      errors[status] = typeof existing === 'string' ? `${existing}; ${text}` : text;
    };
    join(409, '`IDEMPOTENCY_KEY_IN_USE`: a request with this key is still running (see `Retry-After`)');
    join(422, '`IDEMPOTENCY_KEY_REUSED`: the key was used for a different request');
  }
  for (const [status, spec] of Object.entries(errors)) {
    if (typeof spec === 'string') addError(Number(status), spec);
    else if (spec) addError(Number(status), spec.description, spec.schema);
  }

  const description = [
    options.description,
    '',
    `**Authentication:** ${
      options.auth === 'public'
        ? 'none'
        : options.auth === 'optional'
          ? 'optional (cookie session or bearer token)'
          : 'required (cookie session or bearer token)'
    }`,
    `**Access:** ${options.access}`,
  ].join('\n');

  return applyDecorators(
    ApiTags(options.tag),
    ApiOperation({ operationId: options.operationId, summary: options.summary, description }),
    HttpCode(success.status),
    SetMetadata(RESPONSE_SCHEMA, success.schema ?? null),
    success.text
      ? ApiResponse({
          status: success.status,
          description: success.description,
          content: { [success.text.contentType]: { schema: { type: 'string', example: success.text.example } } },
        })
      : ApiResponse({
          status: success.status,
          description: success.description,
          ...(success.schema ? { standardSchema: success.schema } : {}),
        }),
    ...(options.idempotencyKey
      ? [
          ApiHeader({
            name: 'Idempotency-Key',
            required: false,
            description:
              'Optional. A unique key (a UUID is recommended) that makes retries safe: for 24 hours, repeating the same request with the same key returns the original response with `Idempotent-Replayed: true` instead of acting again.',
            schema: { type: 'string', minLength: 1, maxLength: 255 },
          }),
        ]
      : []),
    ...[...errorStatuses.entries()].map(([status, { description: text, schema }]) =>
      ApiResponse({ status, description: text, standardSchema: schema }),
    ),
    ...(options.auth === 'public'
      ? [Public()]
      : [
          ApiBearerAuth(SECURITY_BEARER),
          ApiCookieAuth(SECURITY_COOKIE),
          ...(options.auth === 'optional' ? [Authenticate({ optional: true })] : []),
        ]),
  );
}

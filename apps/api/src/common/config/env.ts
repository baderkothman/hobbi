import { z } from 'zod';

/**
 * Server-only environment contract. Validated once at startup: the app refuses to boot on an
 * invalid or missing value instead of falling back to an insecure default (DEPLOYMENT.md §4).
 * Every variable is listed, with placeholders only, in `apps/api/.env.example`.
 */

const booleanString = z
  .enum(['true', 'false', '1', '0'])
  .transform((value) => value === 'true' || value === '1');

const origin = z.url({ protocol: /^https?$/ }).transform((value) => new URL(value).origin);

const csvOrigins = z
  .string()
  .default('')
  .transform((value) =>
    value
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean),
  )
  .pipe(z.array(origin));

const postgresUrl = z.url({ protocol: /^postgres(ql)?$/ });

/** `@nestjs/authentication` durations: `15m`, `30d`, … */
const duration = z.string().regex(/^\d+(ms|s|m|h|d)$/, 'Expected a duration such as 15m or 30d');

export const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().min(1).default('0.0.0.0'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3002),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'log', 'debug', 'verbose']).default('log'),
    LOG_FORMAT: z.enum(['json', 'pretty']).optional(),
    /** Number of trusted reverse-proxy hops (Railway: 1). Determines `req.ip` for rate limiting. */
    TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
    /** Browser origins allowed to call the API with credentials (CORS + CSRF trusted origins). */
    CORS_ORIGINS: csvOrigins,
    SWAGGER_ENABLED: booleanString.default(true),
    /** On SIGTERM, readiness fails immediately; the process then waits this long before closing (Railway: ~5000). */
    SHUTDOWN_GRACE_MS: z.coerce.number().int().min(0).max(30_000).default(0),

    DATABASE_URL: postgresUrl,
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
    /** `verify-full` in hosted environments (Neon); `disable` for the local Docker database. */
    DATABASE_SSL: z.enum(['disable', 'require', 'verify-full']).default('disable'),
    /**
     * Client-side query timeout. A server-side `statement_timeout` startup parameter is not used
     * because Neon's pooled (PgBouncer) endpoint rejects unknown startup parameters.
     */
    DATABASE_QUERY_TIMEOUT_MS: z.coerce.number().int().min(100).max(120_000).default(15_000),

    /** `memory` is for unit tests and the OpenAPI export only. */
    STORAGE_DRIVER: z.enum(['s3', 'memory']).default('s3'),
    STORAGE_ENDPOINT: z.url({ protocol: /^https?$/ }).optional(),
    STORAGE_REGION: z.string().min(1).default('auto'),
    STORAGE_BUCKET: z.string().min(3).max(63).optional(),
    STORAGE_ACCESS_KEY_ID: z.string().min(1).optional(),
    STORAGE_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    /** Path-style addressing (`endpoint/bucket/key`); required by MinIO, accepted by R2. */
    STORAGE_FORCE_PATH_STYLE: booleanString.default(true),

    /** HS256 key for access tokens: at least 32 bytes of randomness (`openssl rand -base64 48`). */
    AUTH_JWT_SECRET: z.string().min(32, 'Must be at least 32 characters'),
    AUTH_JWT_ISSUER: z.string().min(1).default('hobbi-api'),
    AUTH_JWT_AUDIENCE: z.string().min(1).default('hobbi-native'),
    AUTH_ACCESS_TOKEN_TTL: duration.default('15m'),
    AUTH_REFRESH_TOKEN_TTL: duration.default('30d'),
    AUTH_REFRESH_FAMILY_TTL: duration.default('90d'),
    AUTH_SESSION_TTL: duration.default('7d'),
    AUTH_SESSION_IDLE_TTL: duration.default('1d'),
    /** `false` only for plain-HTTP development hosts other than localhost; the cookie becomes `sid`. */
    AUTH_COOKIE_SECURE: booleanString.default(true),
    /** scrypt cost (log2 N). 17 is the OWASP minimum and the production floor; tests use 10. */
    AUTH_PASSWORD_LOG_N: z.coerce.number().int().min(10).max(20).default(17),
    /** Web page that receives `?token=` and posts the new password (BR-ACC-6). */
    PASSWORD_RESET_URL: z.url({ protocol: /^https?$/ }),
    PASSWORD_RESET_TTL: duration.default('30m'),
    /** Web page that receives `?token=` for club manager invitations (BR-CLB-3). */
    CLUB_INVITATION_URL: z.url({ protocol: /^https?$/ }),

    /** `log` prints mail (dev), `memory` keeps it (tests), `smtp` sends it (hosted; provider per Q-10). */
    MAIL_TRANSPORT: z.enum(['log', 'memory', 'smtp']).default('log'),
    MAIL_SMTP_URL: z.url({ protocol: /^smtps?$/ }).optional(),

    /** Push delivery (Q-11): `log` prints a redacted summary, `memory` keeps messages for tests, `expo` calls the Expo Push Service. */
    PUSH_TRANSPORT: z.enum(['log', 'memory', 'expo']).default('log'),
    /** Expo's send endpoint; overridable so tests can point it at a local server. */
    EXPO_PUSH_URL: z.url({ protocol: /^https?$/ }).default('https://exp.host/--/api/v2/push/send'),
    /** Optional: required only when "enhanced push security" is enabled for the Expo project. */
    EXPO_ACCESS_TOKEN: z.string().min(20).optional(),
    /** Where outbox messages live (D-009, D-017): `postgres`, or `memory` only for the OpenAPI export, which has no database. */
    OUTBOX_DRIVER: z.enum(['postgres', 'memory']).default('postgres'),
    /** Session announcements per account per hour (BR-ATT-3). */
    ANNOUNCEMENT_RATE_LIMIT_PER_HOUR: z.coerce.number().int().min(1).default(30),
    /** Reports per account per hour (BR-SAF-2). */
    REPORT_RATE_LIMIT_PER_HOUR: z.coerce.number().int().min(1).default(20),
    /** Messages sent per account per minute (API_STANDARDS §12). */
    MESSAGE_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(60),
    /** Recipients per campaign fan-out batch; each batch is one outbox message and one transaction (M11). */
    CAMPAIGN_FANOUT_BATCH: z.coerce.number().int().min(1).max(10000).default(1000),
    /** Broadcasts to activity participants per account per hour (BR-MSG-6). */
    BROADCAST_RATE_LIMIT_PER_HOUR: z.coerce.number().int().min(1).default(30),
    MAIL_FROM: z.string().min(3).default('Hobbi <no-reply@example.com>'),

    /** HMAC key for opaque pagination cursors (API_STANDARDS §6): at least 32 random characters. */
    CURSOR_SIGNING_SECRET: z.string().min(32, 'Must be at least 32 characters'),

    /** Lifetime of presigned upload URLs and of download URLs handed to clients (BR-MED-1, BR-MED-5). */
    MEDIA_UPLOAD_URL_TTL: duration.default('10m'),
    MEDIA_DOWNLOAD_URL_TTL: duration.default('15m'),
    /** Rejected media is purged this many days after the decision unless appealed (Q-09, Q-12). */
    MEDIA_APPEAL_WINDOW_DAYS: z.coerce.number().int().min(1).max(365).default(30),
    MEDIA_UPLOAD_RATE_LIMIT_PER_HOUR: z.coerce.number().int().min(1).default(30),
    /** Manager invitations per account per hour: invitations email arbitrary addresses. */
    INVITATION_RATE_LIMIT_PER_HOUR: z.coerce.number().int().min(1).default(20),

    /** Scheduled sweeps (account anonymization, …). Off in tests, which call the sweeps directly. */
    JOBS_ENABLED: booleanString.default(true),
    /** Grace period between a deletion request and anonymization (Q-08). */
    ACCOUNT_DELETION_GRACE_DAYS: z.coerce.number().int().min(1).max(90).default(14),

    /** How long a waitlist offer holds its seat (Q-03). */
    WAITLIST_OFFER_TTL_HOURS: z.coerce.number().int().min(1).max(72).default(12),
    /** Offers end this long before the session starts; closer to the start, freed seats return to open booking (Q-03, Q-28). */
    WAITLIST_OFFER_CUTOFF_HOURS: z.coerce.number().int().min(0).max(48).default(2),
    /** Club staff see an approved participant's phone until this many days after the session ends (Q-17). */
    PHONE_DISCLOSURE_DAYS: z.coerce.number().int().min(0).max(90).default(7),

    /** Requests per minute per signed-in user (or per IP when anonymous). */
    RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(120),
    /** Sign-in/sign-up/password-change attempts per minute, per IP and per email. */
    AUTH_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(10),
    /** Password reset requests per hour, per IP and per email. */
    PASSWORD_RESET_RATE_LIMIT_PER_HOUR: z.coerce.number().int().min(1).default(5),
  })
  .superRefine((env, ctx) => {
    if (env.STORAGE_DRIVER === 's3') {
      for (const key of [
        'STORAGE_ENDPOINT',
        'STORAGE_BUCKET',
        'STORAGE_ACCESS_KEY_ID',
        'STORAGE_SECRET_ACCESS_KEY',
      ] as const) {
        if (!env[key]) {
          ctx.addIssue({ code: 'custom', path: [key], message: 'Required when STORAGE_DRIVER=s3' });
        }
      }
    }
    if (env.MAIL_TRANSPORT === 'smtp' && !env.MAIL_SMTP_URL) {
      ctx.addIssue({ code: 'custom', path: ['MAIL_SMTP_URL'], message: 'Required when MAIL_TRANSPORT=smtp' });
    }
    if (env.NODE_ENV === 'production') {
      if (env.AUTH_PASSWORD_LOG_N < 17) {
        ctx.addIssue({ code: 'custom', path: ['AUTH_PASSWORD_LOG_N'], message: 'Must be at least 17 in production' });
      }
      if (!env.AUTH_COOKIE_SECURE) {
        ctx.addIssue({ code: 'custom', path: ['AUTH_COOKIE_SECURE'], message: 'Must be true in production' });
      }
      if (env.MAIL_TRANSPORT !== 'smtp') {
        ctx.addIssue({ code: 'custom', path: ['MAIL_TRANSPORT'], message: 'Must be smtp in production' });
      }
      if (env.PUSH_TRANSPORT !== 'expo') {
        ctx.addIssue({ code: 'custom', path: ['PUSH_TRANSPORT'], message: 'Must be expo in production' });
      }
      if (!env.EXPO_PUSH_URL.startsWith('https://')) {
        ctx.addIssue({ code: 'custom', path: ['EXPO_PUSH_URL'], message: 'Must be https in production' });
      }
      if (env.OUTBOX_DRIVER !== 'postgres') {
        ctx.addIssue({ code: 'custom', path: ['OUTBOX_DRIVER'], message: 'Must be postgres in production' });
      }
      if (!env.CLUB_INVITATION_URL.startsWith('https://')) {
        ctx.addIssue({ code: 'custom', path: ['CLUB_INVITATION_URL'], message: 'Must be https in production' });
      }
      if (!env.PASSWORD_RESET_URL.startsWith('https://')) {
        ctx.addIssue({ code: 'custom', path: ['PASSWORD_RESET_URL'], message: 'Must be https in production' });
      }
      if (env.DATABASE_SSL === 'disable') {
        ctx.addIssue({ code: 'custom', path: ['DATABASE_SSL'], message: 'TLS is required in production' });
      }
      if (env.STORAGE_DRIVER !== 's3') {
        ctx.addIssue({ code: 'custom', path: ['STORAGE_DRIVER'], message: 'Must be s3 in production' });
      }
      env.CORS_ORIGINS.forEach((value, index) => {
        if (!value.startsWith('https://')) {
          ctx.addIssue({ code: 'custom', path: ['CORS_ORIGINS', index], message: 'Must be https in production' });
        }
      });
    }
  });

export type Env = z.infer<typeof EnvSchema>;

/**
 * Parses the environment. The error lists variable names and messages only — never values,
 * which may be secrets.
 */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = EnvSchema.safeParse(source);
  if (!result.success) {
    const lines = result.error.issues.map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`);
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  return result.data;
}

export function logFormat(env: Env): 'json' | 'pretty' {
  return env.LOG_FORMAT ?? (env.NODE_ENV === 'development' ? 'pretty' : 'json');
}

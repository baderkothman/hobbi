/**
 * Test environment. Suites always run against the isolated `hobbi_test` database and the
 * `hobbi-test` bucket from the local compose project (LOCAL_DEVELOPMENT.md), never the dev data.
 * CI overrides these through the same variable names.
 */
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://developer:localdev@127.0.0.1:5433/hobbi_test';

export const TEST_ENV: Record<string, string> = {
  NODE_ENV: 'test',
  LOG_LEVEL: process.env.TEST_LOG_LEVEL ?? 'fatal',
  DATABASE_URL: TEST_DATABASE_URL,
  DATABASE_SSL: 'disable',
  CORS_ORIGINS: 'http://localhost:3000',
  STORAGE_DRIVER: 's3',
  STORAGE_ENDPOINT: process.env.TEST_STORAGE_ENDPOINT ?? 'http://127.0.0.1:9000',
  STORAGE_REGION: 'us-east-1',
  STORAGE_BUCKET: process.env.TEST_STORAGE_BUCKET ?? 'hobbi-test',
  STORAGE_ACCESS_KEY_ID: process.env.TEST_STORAGE_ACCESS_KEY_ID ?? 'developer',
  STORAGE_SECRET_ACCESS_KEY: process.env.TEST_STORAGE_SECRET_ACCESS_KEY ?? 'localdev-storage',
  // Test-only signing key; never used outside the test suites.
  AUTH_JWT_SECRET: 'test-only-jwt-secret-0123456789-abcdefghijklmnop',
  AUTH_PASSWORD_LOG_N: '10',
  PASSWORD_RESET_URL: 'http://localhost:3000/reset-password',
  CLUB_INVITATION_URL: 'http://localhost:3000/club-invitations/accept',
  INVITATION_RATE_LIMIT_PER_HOUR: '10000',
  MAIL_TRANSPORT: 'memory',
  PUSH_TRANSPORT: 'memory',
  ANNOUNCEMENT_RATE_LIMIT_PER_HOUR: '10000',
  REPORT_RATE_LIMIT_PER_HOUR: '10000',
  BROADCAST_RATE_LIMIT_PER_HOUR: '10000',
  MESSAGE_RATE_LIMIT_PER_MINUTE: '10000',
  JOBS_ENABLED: 'false',
  CURSOR_SIGNING_SECRET: 'test-only-cursor-secret-0123456789-abcdefghijk',
  MEDIA_UPLOAD_RATE_LIMIT_PER_HOUR: '10000',
  // High enough that suites are not throttled; rate-limit tests override it.
  RATE_LIMIT_PER_MINUTE: '10000',
  AUTH_RATE_LIMIT_PER_MINUTE: '10000',
  PASSWORD_RESET_RATE_LIMIT_PER_HOUR: '10000',
};

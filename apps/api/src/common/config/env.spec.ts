import { readFileSync } from 'node:fs';
import { EnvSchema, parseEnv } from './env.js';

const base = {
  DATABASE_URL: 'postgresql://user:pass@localhost:5433/hobbi',
  STORAGE_DRIVER: 'memory',
  AUTH_JWT_SECRET: 'x'.repeat(40),
  CURSOR_SIGNING_SECRET: 'c'.repeat(40),
  PASSWORD_RESET_URL: 'http://localhost:3000/reset-password',
  CLUB_INVITATION_URL: 'http://localhost:3000/club-invitations/accept',
};

describe('parseEnv', () => {
  it('applies defaults (port 3002, all interfaces)', () => {
    const env = parseEnv(base);
    expect(env).toMatchObject({ NODE_ENV: 'development', PORT: 3002, HOST: '0.0.0.0', DATABASE_SSL: 'disable' });
    expect(env.CORS_ORIGINS).toEqual([]);
  });

  it('honours the platform PORT', () => {
    expect(parseEnv({ ...base, PORT: '8080' }).PORT).toBe(8080);
  });

  it('normalises CORS origins and rejects non-http values', () => {
    expect(parseEnv({ ...base, CORS_ORIGINS: 'http://localhost:3000/, https://app.example.com' }).CORS_ORIGINS).toEqual([
      'http://localhost:3000',
      'https://app.example.com',
    ]);
    expect(() => parseEnv({ ...base, CORS_ORIGINS: 'javascript:alert(1)' })).toThrow(/CORS_ORIGINS/);
  });

  it('requires the S3 settings when STORAGE_DRIVER=s3', () => {
    expect(() => parseEnv({ ...base, STORAGE_DRIVER: 's3' })).toThrow(/STORAGE_BUCKET: Required when STORAGE_DRIVER=s3/);
  });

  it('enforces production rules', () => {
    const production = {
      ...base,
      NODE_ENV: 'production',
      STORAGE_DRIVER: 's3',
      STORAGE_ENDPOINT: 'https://example.r2.cloudflarestorage.com',
      STORAGE_BUCKET: 'hobbi-prod',
      STORAGE_ACCESS_KEY_ID: 'id',
      STORAGE_SECRET_ACCESS_KEY: 'secret',
      MAIL_TRANSPORT: 'smtp',
      MAIL_SMTP_URL: 'smtps://user:pass@smtp.example.com',
      PASSWORD_RESET_URL: 'https://app.example.com/reset-password',
      CLUB_INVITATION_URL: 'https://app.example.com/club-invitations/accept',
      PUSH_TRANSPORT: 'expo',
    };
    expect(() => parseEnv({ ...production, CORS_ORIGINS: 'http://app.example.com' })).toThrow(/DATABASE_SSL[\s\S]*CORS_ORIGINS/);
    expect(() => parseEnv({ ...production, PUSH_TRANSPORT: 'log', DATABASE_SSL: 'verify-full', CORS_ORIGINS: 'https://app.example.com' })).toThrow(/PUSH_TRANSPORT: Must be expo/);
    expect(() => parseEnv({ ...production, OUTBOX_DRIVER: 'memory', DATABASE_SSL: 'verify-full', CORS_ORIGINS: 'https://app.example.com' })).toThrow(/OUTBOX_DRIVER: Must be postgres/);
    expect(parseEnv({ ...production, DATABASE_SSL: 'verify-full', CORS_ORIGINS: 'https://app.example.com' }).NODE_ENV).toBe(
      'production',
    );
  });

  it('rejects weak auth settings in production', () => {
    expect(() => parseEnv({ ...base, NODE_ENV: 'production', AUTH_PASSWORD_LOG_N: '12' })).toThrow(/AUTH_PASSWORD_LOG_N/);
    expect(() => parseEnv({ ...base, AUTH_JWT_SECRET: 'short' })).toThrow(/AUTH_JWT_SECRET/);
    expect(() => parseEnv({ ...base, CURSOR_SIGNING_SECRET: 'short' })).toThrow(/CURSOR_SIGNING_SECRET/);
  });

  it('never includes values in its error message', () => {
    try {
      parseEnv({ DATABASE_URL: 'not-a-url-with-secret-s3cr3t' });
      expect.unreachable();
    } catch (error) {
      expect(String(error)).not.toContain('s3cr3t');
      expect(String(error)).toContain('DATABASE_URL');
    }
  });

  it('refuses each insecure production setting on its own (Phase 4)', () => {
    const good = {
      ...base,
      NODE_ENV: 'production',
      STORAGE_DRIVER: 's3',
      STORAGE_ENDPOINT: 'https://example.r2.cloudflarestorage.com',
      STORAGE_BUCKET: 'hobbi-prod',
      STORAGE_ACCESS_KEY_ID: 'id',
      STORAGE_SECRET_ACCESS_KEY: 'secret',
      MAIL_TRANSPORT: 'smtp',
      MAIL_SMTP_URL: 'smtps://user:pass@smtp.example.com',
      PASSWORD_RESET_URL: 'https://app.example.com/reset-password',
      CLUB_INVITATION_URL: 'https://app.example.com/club-invitations/accept',
      PUSH_TRANSPORT: 'expo',
      DATABASE_SSL: 'verify-full',
      CORS_ORIGINS: 'https://app.example.com',
    };
    expect(parseEnv(good).NODE_ENV).toBe('production');
    const refusals: [Record<string, string>, RegExp][] = [
      [{ AUTH_COOKIE_SECURE: 'false' }, /AUTH_COOKIE_SECURE/],
      [{ AUTH_PASSWORD_LOG_N: '12' }, /AUTH_PASSWORD_LOG_N/],
      [{ MAIL_TRANSPORT: 'log' }, /MAIL_TRANSPORT/],
      [{ PUSH_TRANSPORT: 'memory' }, /PUSH_TRANSPORT/],
      [{ EXPO_PUSH_URL: 'http://exp.host/--/api/v2/push/send' }, /EXPO_PUSH_URL/],
      [{ OUTBOX_DRIVER: 'memory' }, /OUTBOX_DRIVER/],
      [{ CLUB_INVITATION_URL: 'http://app.example.com/invite' }, /CLUB_INVITATION_URL/],
      [{ PASSWORD_RESET_URL: 'http://app.example.com/reset' }, /PASSWORD_RESET_URL/],
      [{ DATABASE_SSL: 'disable' }, /DATABASE_SSL/],
      [{ STORAGE_DRIVER: 'memory' }, /STORAGE_DRIVER/],
      [{ CORS_ORIGINS: 'http://app.example.com' }, /CORS_ORIGINS/],
      [{ AUTH_JWT_SECRET: 'short' }, /AUTH_JWT_SECRET/],
    ];
    for (const [change, error] of refusals) expect(() => parseEnv({ ...good, ...change }), JSON.stringify(change)).toThrow(error);
  });

  it('documents every setting in .env.example (names only)', () => {
    const example = readFileSync(new URL('../../../.env.example', import.meta.url), 'utf8');
    const named = new Set([...example.matchAll(/^#?\s*([A-Z][A-Z0-9_]+)=/gm)].map((m) => m[1]));
    const missing = Object.keys(EnvSchema.shape).filter((key) => !named.has(key));
    expect(missing).toEqual([]);
  });
});


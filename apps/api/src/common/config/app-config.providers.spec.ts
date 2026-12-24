import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { AppConfig } from './app-config.js';
import { appConfigProvider, validateEnv } from './app-config.providers.js';

const KEYS = ['DATABASE_URL', 'STORAGE_DRIVER', 'AUTH_JWT_SECRET', 'CURSOR_SIGNING_SECRET', 'PASSWORD_RESET_URL', 'CLUB_INVITATION_URL', 'CORS_ORIGINS'];

describe('AppConfigModule with a .env loaded by ConfigModule (G-14)', () => {
  const saved: Record<string, string | undefined> = {};
  beforeEach(() => {
    for (const k of KEYS) {
      saved[k] = process.env[k];
      delete process.env[k];
    }
  });
  afterEach(() => {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  it('keeps list values such as CORS_ORIGINS', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hobbi-env-'));
    const envFile = join(dir, '.env');
    writeFileSync(
      envFile,
      [
        'DATABASE_URL=postgresql://user:pass@localhost:5433/hobbi',
        'STORAGE_DRIVER=memory',
        `AUTH_JWT_SECRET=${'x'.repeat(40)}`,
        `CURSOR_SIGNING_SECRET=${'c'.repeat(40)}`,
        'PASSWORD_RESET_URL=http://localhost:3000/reset-password',
        'CLUB_INVITATION_URL=http://localhost:3000/club-invitations/accept',
        'CORS_ORIGINS=http://localhost:3000,https://app.example.com',
      ].join('\n'),
    );
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ envFilePath: envFile, validate: validateEnv })],
      providers: [appConfigProvider],
    }).compile();
    expect(moduleRef.get(AppConfig).env.CORS_ORIGINS).toEqual(['http://localhost:3000', 'https://app.example.com']);
  });

  it('still fails fast on an invalid environment', () => {
    expect(() => validateEnv({ CORS_ORIGINS: 'javascript:alert(1)' })).toThrow();
  });
});

import { buildPoolConfig } from './pool-config.js';

describe('buildPoolConfig', () => {
  const base = { max: 10, queryTimeoutMs: 15_000 };

  it('strips TLS parameters from the URL so DATABASE_SSL is authoritative', () => {
    const config = buildPoolConfig({
      ...base,
      url: 'postgresql://u:p@ep-x-pooler.eu-central-1.aws.neon.tech/hobbi?sslmode=require&channel_binding=require',
      ssl: 'verify-full',
    });
    expect(config.connectionString).not.toContain('sslmode');
    expect(config.connectionString).toContain('channel_binding=require');
    expect(config.ssl).toEqual({ rejectUnauthorized: true });
  });

  it('disables TLS for the local database', () => {
    expect(buildPoolConfig({ ...base, url: 'postgresql://u:p@127.0.0.1:5433/hobbi', ssl: 'disable' }).ssl).toBe(false);
  });

  it('sets pool size and timeouts', () => {
    expect(buildPoolConfig({ ...base, url: 'postgresql://u:p@h/db', ssl: 'require' })).toMatchObject({
      max: 10,
      query_timeout: 15_000,
      connectionTimeoutMillis: 5_000,
      ssl: { rejectUnauthorized: false },
    });
  });
});

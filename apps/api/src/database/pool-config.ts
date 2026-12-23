import type { PoolConfig } from 'pg';

export type DatabaseSslMode = 'disable' | 'require' | 'verify-full';

/** Query parameters that would override the explicit `ssl` option inside node-postgres. */
const SSL_URL_PARAMS = ['sslmode', 'ssl', 'sslcert', 'sslkey', 'sslrootcert', 'uselibpqcompat'];

/**
 * node-postgres lets TLS parameters in the connection string override the `ssl` option, so they
 * are removed here and TLS is controlled only by `DATABASE_SSL` (D-006).
 */
export function buildPoolConfig(options: {
  url: string;
  ssl: DatabaseSslMode;
  max: number;
  queryTimeoutMs: number;
  applicationName?: string;
}): PoolConfig {
  const url = new URL(options.url);
  for (const param of SSL_URL_PARAMS) url.searchParams.delete(param);
  return {
    connectionString: url.toString(),
    ssl:
      options.ssl === 'disable'
        ? false
        : // `require` encrypts without verifying the certificate (libpq semantics); prefer `verify-full`.
          { rejectUnauthorized: options.ssl === 'verify-full' },
    max: options.max,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    query_timeout: options.queryTimeoutMs,
    application_name: options.applicationName ?? 'hobbi-api',
  };
}

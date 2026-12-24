import type { Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from './app-config.js';
import { parseEnv } from './env.js';

/**
 * Validates the environment and fails fast, but hands the **raw** values back to ConfigModule.
 * ConfigModule writes what `validate` returns into `process.env` and drops anything that is not a
 * string, number or boolean; returning the parsed object made `CORS_ORIGINS` (an array) vanish when
 * `.env` was loaded by ConfigModule (`nest start --watch`), leaving CORS and CSRF with no trusted
 * origins (FRONTEND_API_GAPS G-14). `AppConfig` parses `process.env` once, below.
 */
export function validateEnv(raw: Record<string, unknown>): Record<string, unknown> {
  parseEnv(raw as Record<string, string | undefined>);
  return raw;
}

export const appConfigProvider: Provider = {
  provide: AppConfig,
  // Injecting ConfigService guarantees `.env` has been loaded into process.env first.
  inject: [ConfigService],
  useFactory: (_config: ConfigService) => new AppConfig(parseEnv(process.env)),
};


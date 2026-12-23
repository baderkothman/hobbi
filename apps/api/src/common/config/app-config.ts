import type { Env } from './env.js';

/**
 * Typed, validated configuration. Inject `AppConfig` instead of reading `process.env`.
 * Kept free of module side effects so unit tests can construct it directly.
 */
export class AppConfig {
  constructor(readonly env: Env) {}

  get isProduction(): boolean {
    return this.env.NODE_ENV === 'production';
  }
}

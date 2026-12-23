import { Global, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { parseEnv, type Env } from './env.js';

/** Typed, validated configuration. Inject `AppConfig` instead of reading `process.env`. */
export class AppConfig {
  constructor(readonly env: Env) {}

  get isProduction(): boolean {
    return this.env.NODE_ENV === 'production';
  }
}

@Global()
@Module({
  imports: [
    ConfigModule.forRoot({
      // `.env` is a local convenience only; hosted environments inject real variables.
      ignoreEnvFile: process.env.NODE_ENV === 'production' || process.env.NODE_ENV === 'test',
      validate: (raw) => parseEnv(raw as Record<string, string | undefined>),
    }),
  ],
  providers: [
    {
      provide: AppConfig,
      // Injecting ConfigService guarantees `.env` has been loaded into process.env first.
      inject: [ConfigService],
      useFactory: (_config: ConfigService) => new AppConfig(parseEnv(process.env)),
    },
  ],
  exports: [AppConfig],
})
export class AppConfigModule {}

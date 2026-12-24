import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppConfig } from './app-config.js';
import { appConfigProvider, validateEnv } from './app-config.providers.js';

export { AppConfig };

@Global()
@Module({
  imports: [
    ConfigModule.forRoot({
      // `.env` is a local convenience only; hosted environments inject real variables.
      ignoreEnvFile: process.env.NODE_ENV === 'production' || process.env.NODE_ENV === 'test',
      validate: validateEnv,
    }),
  ],
  providers: [appConfigProvider],
  exports: [AppConfig],
})
export class AppConfigModule {}

import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule, ObserveInstrument } from './app.module.js';
import { configureApp } from './app.setup.js';
import { AppConfig } from './common/config/app-config.module.js';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    instrument: ObserveInstrument,
    bodyParser: false,
    bufferLogs: true,
  });
  configureApp(app);
  const { env } = app.get(AppConfig);
  // Hosting platforms (Railway) inject PORT; bind all interfaces so the platform can reach it.
  await app.listen(env.PORT, env.HOST);
  new Logger('Bootstrap').log({ msg: 'listening', port: env.PORT, nodeEnv: env.NODE_ENV });
}

await bootstrap();

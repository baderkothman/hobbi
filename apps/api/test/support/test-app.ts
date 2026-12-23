import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import { TEST_ENV } from './test-env.js';

/**
 * Boots the real application (all global pipes, filters, security middleware and versioning) for
 * Supertest. `env` overrides individual variables for this app only.
 */
export async function createTestApp(env: Record<string, string> = {}): Promise<NestExpressApplication> {
  const previous = { ...process.env };
  Object.assign(process.env, TEST_ENV, env);
  try {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    const app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false });
    configureApp(app);
    await app.init();
    return app;
  } finally {
    process.env = previous;
  }
}

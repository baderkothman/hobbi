import { readFileSync } from 'node:fs';
import { VersioningType } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppConfig } from './common/config/app-config.module.js';
import { logFormat } from './common/config/env.js';
import { accessLogMiddleware } from './common/http/access-log.middleware.js';
import { requestIdMiddleware } from './common/http/request-context.js';
import { AppLogger } from './common/logging/app-logger.js';
import { buildOpenApiDocument } from './common/swagger/openapi.js';
import { RealtimeIoAdapter } from './modules/realtime/realtime.adapter.js';

export const JSON_BODY_LIMIT = '100kb';

export function apiVersion(): string {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
  return pkg.version;
}

/**
 * Everything the HTTP app needs besides its module graph. Shared by `main.ts` and the e2e tests so
 * tests exercise the real security, versioning and error configuration. The app must be created
 * with `{ bodyParser: false }` so the JSON limit below is the only parser.
 */
export function configureApp(app: NestExpressApplication): NestExpressApplication {
  const config = app.get(AppConfig);
  const { env } = config;

  app.useLogger(new AppLogger({ format: logFormat(env), level: env.LOG_LEVEL }));
  app.set('trust proxy', env.TRUST_PROXY);
  app.disable('x-powered-by');
  app.enableShutdownHooks();

  app.use(requestIdMiddleware);
  app.use(accessLogMiddleware);
  app.use(helmet());
  app.useBodyParser('json', { limit: JSON_BODY_LIMIT });

  const allowed = new Set(env.CORS_ORIGINS);
  app.enableCors({
    origin: (origin: string | undefined, callback: (error: Error | null, allow?: boolean) => void) =>
      // No Origin: native apps and server-to-server calls, where CORS does not apply.
      callback(null, origin === undefined || allowed.has(origin)),
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-Request-Id'],
    exposedHeaders: ['X-Request-Id', 'Retry-After', 'Location', 'Idempotent-Replayed'],
    maxAge: 600,
  });
  // Cookie-authenticated unsafe requests must come from the API's own origin or an allowed web origin.
  app.enableCsrfProtection({ trustedOrigins: env.CORS_ORIGINS });

  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  // Socket.IO on the same server, path `/socket.io`, namespace `/realtime` (WEBSOCKET_EVENTS.md).
  app.useWebSocketAdapter(new RealtimeIoAdapter(app, env.CORS_ORIGINS));

  if (env.SWAGGER_ENABLED) {
    const document = buildOpenApiDocument(app, apiVersion());
    SwaggerModule.setup('docs', app, document, {
      jsonDocumentUrl: 'docs/openapi.json',
      customSiteTitle: 'Hobbi API',
      swaggerOptions: { persistAuthorization: false, displayOperationId: true },
    });
  }
  return app;
}

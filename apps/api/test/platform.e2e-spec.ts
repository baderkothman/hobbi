import type { NestExpressApplication } from '@nestjs/platform-express';
import { HealthLiveResponse, HealthReadyResponse, ProblemDetails } from '@hobbi/validation';
import request from 'supertest';
import { createTestApp } from './support/test-app.js';

describe('Platform (F1): health, errors, security headers, CORS, docs', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });
  afterAll(async () => {
    await app.close();
  });

  describe('health', () => {
    it('GET /health/live → 200 and a request id', async () => {
      const res = await request(app.getHttpServer()).get('/health/live').expect(200);
      expect(HealthLiveResponse.parse(res.body)).toEqual({ status: 'ok' });
      expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    });

    it('GET /health/ready → 200 with the real database and storage', async () => {
      const res = await request(app.getHttpServer()).get('/health/ready').expect(200);
      expect(HealthReadyResponse.parse(res.body)).toEqual({ status: 'ok', checks: { database: 'up', storage: 'up' } });
    });

    it('health routes are version-neutral', async () => {
      await request(app.getHttpServer()).get('/v1/health/live').expect(404);
    });

    it('echoes a well-formed inbound X-Request-Id and replaces a malformed one', async () => {
      const ok = await request(app.getHttpServer()).get('/health/live').set('X-Request-Id', 'edge-12345678');
      expect(ok.headers['x-request-id']).toBe('edge-12345678');
      const bad = await request(app.getHttpServer()).get('/health/live').set('X-Request-Id', 'bad id<script>');
      expect(bad.headers['x-request-id']).not.toBe('bad id<script>');
    });
  });

  describe('problem details', () => {
    it('unknown route → 404 application/problem+json with code and request id', async () => {
      const res = await request(app.getHttpServer()).get('/v1/nope').expect(404);
      expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
      const body = ProblemDetails.parse(res.body);
      expect(body).toMatchObject({ status: 404, code: 'NOT_FOUND', type: '/problems/not-found' });
      expect(body.requestId).toBe(res.headers['x-request-id']);
    });

    it('malformed JSON → 400 BAD_REQUEST', async () => {
      const res = await request(app.getHttpServer())
        .post('/v1/nope')
        .set('Content-Type', 'application/json')
        .send('{"broken":');
      expect(res.status).toBe(400);
      expect(ProblemDetails.parse(res.body).code).toBe('BAD_REQUEST');
    });

    it('body over 100 KB → 413 PAYLOAD_TOO_LARGE', async () => {
      const res = await request(app.getHttpServer())
        .post('/v1/nope')
        .set('Content-Type', 'application/json')
        .send(JSON.stringify({ blob: 'x'.repeat(120 * 1024) }));
      expect(res.status).toBe(413);
      expect(ProblemDetails.parse(res.body).code).toBe('PAYLOAD_TOO_LARGE');
    });
  });

  describe('security', () => {
    it('sets security headers and hides the framework', async () => {
      const res = await request(app.getHttpServer()).get('/health/live');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['strict-transport-security']).toBeDefined();
      expect(res.headers['x-powered-by']).toBeUndefined();
    });

    it('CORS allows only configured origins, with credentials', async () => {
      const allowed = await request(app.getHttpServer())
        .options('/v1/nope')
        .set('Origin', 'http://localhost:3000')
        .set('Access-Control-Request-Method', 'POST');
      expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:3000');
      expect(allowed.headers['access-control-allow-credentials']).toBe('true');

      const denied = await request(app.getHttpServer())
        .options('/v1/nope')
        .set('Origin', 'https://evil.example')
        .set('Access-Control-Request-Method', 'POST');
      expect(denied.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('rejects a cross-site unsafe request from an untrusted origin → 403 CSRF_REJECTED', async () => {
      const res = await request(app.getHttpServer())
        .post('/v1/nope')
        .set('Origin', 'https://evil.example')
        .set('Sec-Fetch-Site', 'cross-site')
        .send({});
      expect(res.status).toBe(403);
      expect(ProblemDetails.parse(res.body).code).toBe('CSRF_REJECTED');
    });
  });

  describe('docs', () => {
    it('serves Swagger UI and the OpenAPI document', async () => {
      await request(app.getHttpServer()).get('/docs').expect(200);
      const doc = await request(app.getHttpServer()).get('/docs/openapi.json').expect(200);
      expect(doc.body.info.title).toBe('Hobbi API');
      expect(doc.body.paths['/health/ready'].get.operationId).toBe('health.ready');
    });
  });
});

describe('Readiness when dependencies are down', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp({
      DATABASE_URL: 'postgresql://nobody:nothing@127.0.0.1:1/hobbi_test',
      STORAGE_ENDPOINT: 'http://127.0.0.1:1',
    });
  });
  afterAll(async () => {
    await app.close();
  });

  it('GET /health/ready → 503 with per-component status and no internal detail', async () => {
    const res = await request(app.getHttpServer()).get('/health/ready').expect(503);
    expect(res.body).toEqual({ status: 'error', checks: { database: 'down', storage: 'down' } });
  });

  it('liveness stays up', async () => {
    await request(app.getHttpServer()).get('/health/live').expect(200);
  });
});

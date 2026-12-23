import type { NestExpressApplication } from '@nestjs/platform-express';
import type { OpenAPIObject } from '@nestjs/swagger';
import { API_TAGS } from '../src/common/swagger/api-endpoint.decorator.js';
import { buildOpenApiDocument } from '../src/common/swagger/openapi.js';
import { createTestApp } from './support/test-app.js';

type Operation = {
  operationId?: string;
  summary?: string;
  description?: string;
  tags?: string[];
  security?: unknown[];
  responses?: Record<string, { content?: Record<string, { schema?: SchemaRef }> }>;
  requestBody?: { content?: Record<string, { schema?: SchemaRef }> };
};
type SchemaRef = { $ref?: string; example?: unknown };

const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

/** Error responses whose body is deliberately not problem details. Keep this list short and explicit. */
const NON_PROBLEM_ERRORS = new Set(['health.ready 503']);

/** API_STANDARDS §13: every operation is fully documented. Fails the build otherwise. */
describe('OpenAPI completeness', () => {
  let app: NestExpressApplication;
  let document: OpenAPIObject;
  const operations: Array<{ key: string; op: Operation }> = [];

  beforeAll(async () => {
    app = await createTestApp();
    document = buildOpenApiDocument(app, 'test');
    for (const [path, item] of Object.entries(document.paths)) {
      for (const method of METHODS) {
        const op = (item as Record<string, Operation | undefined>)[method];
        if (op) operations.push({ key: `${method.toUpperCase()} ${path}`, op });
      }
    }
  });
  afterAll(async () => {
    await app.close();
  });

  it('documents at least one operation', () => {
    expect(operations.length).toBeGreaterThan(0);
  });

  it('every operation has a stable, unique operationId', () => {
    const ids = operations.map(({ key, op }) => {
      expect(op.operationId, key).toMatch(/^[a-z]+\.[a-z][A-Za-z]+$/);
      return op.operationId;
    });
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('every operation has exactly one of the 22 tags, a summary and a description', () => {
    for (const { key, op } of operations) {
      expect(op.tags, key).toHaveLength(1);
      expect(API_TAGS as readonly string[], key).toContain(op.tags![0]);
      expect(op.summary, key).toBeTruthy();
      expect(op.description, key).toMatch(/\*\*Access:\*\*/);
    }
  });

  it('every operation documents a success response and problem-details errors', () => {
    for (const { key, op } of operations) {
      const statuses = Object.keys(op.responses ?? {});
      const success = statuses.filter((s) => /^2\d\d$/.test(s));
      expect(success.length, key).toBe(1);
      if (success[0] !== '204') expect(op.responses![success[0]!]!.content, `${key} success schema`).toBeDefined();
      for (const status of statuses.filter((s) => Number(s) >= 400)) {
        const expected = NON_PROBLEM_ERRORS.has(`${op.operationId} ${status}`) ? 'application/json' : 'application/problem+json';
        expect(Object.keys(op.responses![status]!.content ?? {}), `${key} ${status}`).toEqual([expected]);
      }
      expect(statuses, key).toEqual(expect.arrayContaining(['400', '429', '500']));
    }
  });

  it('every request body and success response has an example (brief §7)', () => {
    const exampleOf = (schema: SchemaRef | undefined): unknown => {
      if (!schema) return undefined;
      if (schema.example !== undefined) return schema.example;
      const name = schema.$ref?.split('/').pop();
      return name ? (document.components?.schemas?.[name] as SchemaRef | undefined)?.example : undefined;
    };
    for (const { key, op } of operations) {
      for (const media of Object.values(op.requestBody?.content ?? {})) {
        expect(exampleOf(media.schema), `${key} request example`).toBeDefined();
      }
      const success = Object.entries(op.responses ?? {}).find(([status]) => /^2\d\d$/.test(status));
      for (const media of Object.values(success?.[1].content ?? {})) {
        expect(exampleOf(media.schema), `${key} response example`).toBeDefined();
      }
    }
  });

  it('authenticated operations declare both cookie and bearer security and a 401', () => {
    for (const { key, op } of operations) {
      if (!op.security) continue;
      const schemes = op.security.flatMap((entry) => Object.keys(entry as object));
      expect(schemes, key).toEqual(expect.arrayContaining(['bearer', 'session']));
      expect(Object.keys(op.responses ?? {}), key).toContain('401');
    }
  });
});

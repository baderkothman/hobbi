import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { check, SPEC_PATH, toJsonSchema, violations } from './support/contract.js';

/**
 * Phase 4: the contract check itself. If it accepted everything, every suite would pass
 * vacuously, so it must reject wrong statuses, wrong bodies and wrong content types.
 */
describe('Contract check (openapi.json vs responses)', () => {
  afterEach(() => violations.splice(0)); // these cases are meant to fail

  it('converts OpenAPI 3.0 nullable fields, enums and refs into JSON Schema', () => {
    const schema = toJsonSchema({
      type: 'object',
      properties: {
        a: { type: 'string', nullable: true },
        b: { type: 'string', enum: ['x', 'y'], nullable: true },
        c: { allOf: [{ $ref: '#/components/schemas/Thing' }], nullable: true },
      },
      required: ['a', 'b', 'c'],
      additionalProperties: false,
    }) as Record<string, unknown>;
    const validator = z.fromJSONSchema({ ...schema, $defs: { Thing: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } } } as Parameters<typeof z.fromJSONSchema>[0]);
    expect(validator.safeParse({ a: null, b: null, c: null }).success).toBe(true);
    expect(validator.safeParse({ a: 'v', b: 'x', c: { id: '1' } }).success).toBe(true);
    expect(validator.safeParse({ a: 'v', b: 'z', c: null }).success).toBe(false);
    expect(validator.safeParse({ a: 'v', b: 'x', c: {} }).success).toBe(false);
    expect(validator.safeParse({ a: 'v', b: 'x', c: null, extra: 1 }).success).toBe(false);
  });

  it('rejects an undocumented status, a body that breaks the schema, and a wrong content type', () => {
    const spec = JSON.parse(readFileSync(SPEC_PATH, 'utf8')) as { paths: Record<string, unknown> };
    expect(Object.keys(spec.paths).length).toBeGreaterThan(100);
    expect(check('GET', '/health/live', 418, 'application/json', '{}')).toEqual([expect.stringContaining('status not documented')]);
    expect(check('GET', '/v1/categories', 200, 'application/json', '{"data":"not a list"}')).toEqual([expect.stringContaining('does not match')]);
    expect(check('GET', '/v1/categories', 200, 'text/html', '<p>hi</p>')).toEqual([expect.stringContaining('content type')]);
    expect(check('GET', '/v1/me', 401, 'application/problem+json', '{"type":"/problems/x"}')).toEqual([expect.stringContaining('does not match')]);
    // The most specific template wins: `unread-count` is not a conversation id.
    expect(check('GET', '/v1/conversations/unread-count', 200, 'application/json', '{"conversations":1,"messages":2,"clubId":null}')).toEqual([]);
    expect(check('GET', '/socket.io/', 200, 'text/plain', 'ok')).toEqual([]); // not an API operation
  });
});

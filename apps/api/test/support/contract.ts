import { appendFileSync, readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

/**
 * Phase 4 contract check: every response of the e2e run is checked against the committed
 * `openapi.json`, independently of the Zod schemas the API itself uses. For each request that
 * matches a documented operation:
 * - the status must be one the operation documents;
 * - a JSON body must match the documented schema for that status (OpenAPI 3.0, converted to JSON
 *   Schema: `nullable` becomes "or null", refs point at the components);
 * - a non-JSON success must have the documented content type.
 * Failures are collected here and asserted after each test file (contract-setup.ts).
 */

type Json = Record<string, unknown>;
type Schema = Json;
interface Operation {
  operationId: string;
  method: string;
  template: string;
  pattern: RegExp;
  params: number;
  responses: Record<string, { content?: Record<string, { schema?: Schema }> }>;
}

export const SPEC_PATH = new URL('../../openapi.json', import.meta.url);
export const COVERAGE_FILE = join(tmpdir(), 'hobbi-contract-coverage.jsonl');

/** OpenAPI 3.0 → JSON Schema: `nullable` → anyOf with null (enums gain `null`), refs → `$defs`. */
export function toJsonSchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(toJsonSchema);
  if (!node || typeof node !== 'object') return node;
  const out: Json = {};
  for (const [key, value] of Object.entries(node as Json)) {
    if (key === 'nullable' || key === 'example' || key === 'examples') continue;
    if (key === '$ref' && typeof value === 'string') out.$ref = value.replace('#/components/schemas/', '#/$defs/');
    else out[key] = toJsonSchema(value);
  }
  if ((node as Json).nullable === true) {
    if (Array.isArray(out.enum)) out.enum = [...(out.enum as unknown[]), null];
    return { anyOf: [out, { type: 'null' }] };
  }
  return out;
}

class Contract {
  readonly operations: Operation[] = [];
  private readonly defs: Json;
  private readonly cache = new Map<string, z.ZodType>();

  constructor(spec: Json) {
    const components = ((spec.components as Json | undefined)?.schemas ?? {}) as Json;
    this.defs = toJsonSchema(components) as Json;
    for (const [template, item] of Object.entries(spec.paths as Json)) {
      for (const [method, op] of Object.entries(item as Json)) {
        const operation = op as { operationId: string; responses: Operation['responses'] };
        const regex = template.replace(/[.*+?^${}()|[\]\\]/g, (c) => (c === '{' || c === '}' ? c : `\\${c}`)).replace(/\{[^}]+\}/g, '[^/]+');
        this.operations.push({
          operationId: operation.operationId,
          method: method.toUpperCase(),
          template,
          pattern: new RegExp(`^${regex}$`),
          params: (template.match(/\{/g) ?? []).length,
          responses: operation.responses,
        });
      }
    }
    // Most specific first: `/conversations/unread-count` before `/conversations/{id}`.
    this.operations.sort((a, b) => a.params - b.params);
  }

  match(method: string, path: string): Operation | undefined {
    return this.operations.find((o) => o.method === method && o.pattern.test(path));
  }

  validator(operation: Operation, status: string, schema: Schema): z.ZodType {
    const key = `${operation.operationId} ${status}`;
    let validator = this.cache.get(key);
    if (!validator) {
      validator = z.fromJSONSchema({ ...(toJsonSchema(schema) as Json), $defs: this.defs } as Parameters<typeof z.fromJSONSchema>[0]);
      this.cache.set(key, validator);
    }
    return validator;
  }
}

let contract: Contract | undefined;
const load = () => (contract ??= new Contract(JSON.parse(readFileSync(SPEC_PATH, 'utf8')) as Json));

export const violations: string[] = [];

/** Checks one finished exchange; returns the problems found (also collected in `violations`). */
export function check(method: string, path: string, status: number, contentType: string | undefined, body: string): string[] {
  const operation = load().match(method, path);
  if (!operation) return []; // not an API operation (socket.io, /docs, deliberate unknown routes)
  const label = `${operation.operationId} ${method} ${path} → ${status}`;
  const documented = operation.responses[String(status)];
  const problems: string[] = [];
  if (!documented) {
    problems.push(`${label}: status not documented`);
  } else {
    const media = Object.entries(documented.content ?? {});
    const type = (contentType ?? '').split(';')[0]!.trim();
    if (media.length && body.length) {
      const match = media.find(([name]) => name === type || (name === 'application/json' && type === 'application/problem+json'));
      if (!match) problems.push(`${label}: content type ${type} not documented (${media.map(([n]) => n).join(', ')})`);
      else if (match[1].schema && (type.endsWith('json'))) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(body);
        } catch {
          problems.push(`${label}: body is not JSON`);
        }
        if (parsed !== undefined) {
          const result = load().validator(operation, String(status), match[1].schema).safeParse(parsed);
          if (!result.success) {
            const issue = result.error.issues[0]!;
            problems.push(`${label}: body does not match the documented schema at ${issue.path.join('.') || '(root)'}: ${issue.message}`);
          }
        }
      }
    }
  }
  if (status < 300 && !problems.length) {
    try {
      appendFileSync(COVERAGE_FILE, `${operation.operationId}\n`);
    } catch {
      // coverage is a report only
    }
  }
  violations.push(...problems);
  return problems;
}

/** Express middleware for the test app: buffers each response and checks it when it finishes. */
export function contractRecorder(req: IncomingMessage & { originalUrl?: string }, res: ServerResponse, next: () => void): void {
  const chunks: Buffer[] = [];
  const write = res.write.bind(res) as (...args: unknown[]) => boolean;
  const end = res.end.bind(res) as (...args: unknown[]) => ServerResponse;
  const keep = (chunk: unknown) => {
    if (typeof chunk === 'string') chunks.push(Buffer.from(chunk));
    else if (chunk instanceof Uint8Array) chunks.push(Buffer.from(chunk));
  };
  (res as unknown as { write: (...args: unknown[]) => boolean }).write = (...args: unknown[]) => {
    keep(args[0]);
    return write(...args);
  };
  (res as unknown as { end: (...args: unknown[]) => ServerResponse }).end = (...args: unknown[]) => {
    keep(args[0]);
    return end(...args);
  };
  res.on('finish', () => {
    const path = (req.originalUrl ?? req.url ?? '').split('?')[0]!;
    const header = res.getHeader('content-type');
    check(req.method ?? 'GET', path, res.statusCode, typeof header === 'string' ? header : undefined, Buffer.concat(chunks).toString('utf8'));
  });
  next();
}

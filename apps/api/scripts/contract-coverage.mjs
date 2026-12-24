#!/usr/bin/env node
// Phase 4: after a full e2e run, every documented operation must have answered with a 2xx that
// matched openapi.json at least once (recorded by test/support/contract.ts).
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const spec = JSON.parse(readFileSync(new URL('../openapi.json', import.meta.url), 'utf8'));
const all = Object.values(spec.paths).flatMap((item) => Object.values(item).map((op) => op.operationId));
let seen = new Set();
try {
  seen = new Set(readFileSync(join(tmpdir(), 'hobbi-contract-coverage.jsonl'), 'utf8').split('\n').filter(Boolean));
} catch {
  console.error('No coverage file: run `pnpm --filter api test:e2e` first.');
  process.exit(1);
}
const missing = all.filter((id) => !seen.has(id));
console.log(`Contract coverage: ${all.length - missing.length} of ${all.length} operations answered with a documented 2xx.`);
if (missing.length) {
  console.error(`Never exercised successfully:\n  ${missing.join('\n  ')}`);
  process.exit(1);
}

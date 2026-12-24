#!/usr/bin/env node
// Docs check: every OpenAPI operationId appears in docs/SCREEN_ENDPOINT_MATRIX.md (screen or system consumer).
// Usage: node scripts/check-screen-matrix.mjs
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const spec = JSON.parse(readFileSync(resolve(root, 'apps/api/openapi.json'), 'utf8'));
const matrix = readFileSync(resolve(root, 'docs/SCREEN_ENDPOINT_MATRIX.md'), 'utf8');
const ops = Object.values(spec.paths).flatMap((methods) => Object.values(methods)).filter((op) => op?.operationId).map((op) => op.operationId);
const mentioned = new Set([...matrix.matchAll(/`([a-z]+\.[A-Za-z]+)`/g)].map((m) => m[1]));
const missing = ops.filter((id) => !mentioned.has(id));
console.log(`${ops.length} operations, ${ops.length - missing.length} mapped`);
if (missing.length) {
  console.error(`Not mapped to any screen or system consumer: ${missing.join(', ')}`);
  process.exit(1);
}

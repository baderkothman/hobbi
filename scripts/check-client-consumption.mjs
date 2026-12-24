#!/usr/bin/env node
// Phase 4: the shared contracts compile as the web and mobile apps would consume them, without
// changing either app. For each app, a throwaway project extends the app's own tsconfig, resolves
// `@hobbi/api-client` and `@hobbi/types` through their real package `exports` (symlinked), and
// type-checks a smoke file with the app's own TypeScript. It also checks that the client packages
// pull in no server-only modules.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SMOKE = `import { createHobbiClient, type components, type HobbiClient } from '@hobbi/api-client';

const api: HobbiClient = createHobbiClient({ baseUrl: 'http://localhost:3002', credentials: 'include' });

export async function smoke(): Promise<string | undefined> {
  const ready = await api.GET('/health/ready');
  const activity = await api.GET('/v1/activities/{activityId}', { params: { path: { activityId: '00000000-0000-4000-8000-000000000000' } } });
  const title: string | undefined = activity.data?.title;
  const login = await api.POST('/v1/auth/login', { body: { email: 'a@example.com', password: 'correct-horse-battery', client: 'web' } });
  const problem: components['schemas']['ProblemDetails'] | undefined = login.error;
  // @ts-expect-error: not an API path; proves the paths are really typed.
  await api.GET('/v1/not-a-route');
  return title ?? problem?.code ?? String(ready.response.status);
}
`;

let failed = false;
for (const app of ['web', 'mobile']) {
  const dir = mkdtempSync(join(tmpdir(), `hobbi-consume-${app}-`));
  try {
    mkdirSync(join(dir, 'node_modules', '@hobbi'), { recursive: true });
    for (const pkg of ['api-client', 'types']) symlinkSync(join(root, 'packages', pkg), join(dir, 'node_modules', '@hobbi', pkg), 'dir');
    writeFileSync(join(dir, 'smoke.ts'), SMOKE);
    writeFileSync(
      join(dir, 'tsconfig.json'),
      JSON.stringify({ extends: join(root, 'apps', app, 'tsconfig.json'), compilerOptions: { noEmit: true, incremental: false, plugins: [] }, include: [], files: ['smoke.ts'] }, null, 2),
    );
    execFileSync(join(root, 'apps', app, 'node_modules', '.bin', 'tsc'), ['-p', join(dir, 'tsconfig.json')], { stdio: 'pipe' });
    console.log(`${app}: the typed client compiles under the app's tsconfig`);
  } catch (error) {
    failed = true;
    console.error(`${app}: FAILED\n${error.stdout?.toString() ?? ''}${error.stderr?.toString() ?? ''}${error.stdout ? '' : error.message}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const SERVER_ONLY = /from ['"](node:[^'"]+|pg|drizzle-orm[^'"]*|@nestjs\/[^'"]+)['"]|require\(['"](node:|pg|@nestjs)/;
const walk = (dir) => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? walk(join(dir, name)) : [join(dir, name)]));
for (const pkg of ['api-client', 'types', 'validation', 'design-tokens', 'i18n']) {
  const hits = walk(join(root, 'packages', pkg, 'dist')).filter((file) => /\.(js|d\.ts)$/.test(file) && SERVER_ONLY.test(readFileSync(file, 'utf8')));
  if (hits.length) {
    failed = true;
    console.error(`${pkg}: server-only imports in ${hits.join(', ')}`);
  } else console.log(`${pkg}: no server-only imports`);
}
process.exit(failed ? 1 : 0);

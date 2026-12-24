import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { globals: true, include: ['src/**/*.spec.ts'], typecheck: { enabled: true, include: ['src/**/*.spec.ts'] } },
});

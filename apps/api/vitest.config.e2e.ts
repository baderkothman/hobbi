import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts'],
    setupFiles: ['./test/support/setup-env.ts', './test/support/contract-setup.ts'],
    globalSetup: ['./test/support/global-setup.ts'],
    // Suites share one PostgreSQL database.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});

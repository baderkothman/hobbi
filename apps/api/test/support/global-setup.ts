import { rmSync } from 'node:fs';
import { COVERAGE_FILE } from './contract.js';
import { prepareTestDatabase } from './test-database.js';
import { TEST_DATABASE_URL } from './test-env.js';

export default async function globalSetup(): Promise<void> {
  await prepareTestDatabase(TEST_DATABASE_URL);
  // A fresh contract-coverage record for this run (scripts/contract-coverage.mjs reads it).
  rmSync(COVERAGE_FILE, { force: true });
}

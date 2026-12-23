import { prepareTestDatabase } from './test-database.js';
import { TEST_DATABASE_URL } from './test-env.js';

export default async function globalSetup(): Promise<void> {
  await prepareTestDatabase(TEST_DATABASE_URL);
}

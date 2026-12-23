import { TEST_ENV } from './test-env.js';

// Applied before every test file: the app under test reads its configuration from process.env.
Object.assign(process.env, TEST_ENV);

import { violations } from './contract.js';

// Phase 4: after each e2e file, every response it caused must have matched openapi.json.
afterAll(() => {
  expect(violations, 'responses that do not match openapi.json').toEqual([]);
});

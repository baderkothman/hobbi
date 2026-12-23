import { z } from 'zod';
import * as contracts from './index.js';

/** Every example published in OpenAPI must itself be valid, or the docs mislead clients. */
describe('schema examples', () => {
  const withExamples = Object.entries(contracts).flatMap(([name, value]) => {
    if (!(value instanceof z.ZodType)) return [];
    const examples = (value.meta() as { examples?: unknown[] } | undefined)?.examples ?? [];
    return examples.map((example, index) => [`${name}[${index}]`, value, example] as const);
  });

  it('finds examples to check', () => {
    expect(withExamples.length).toBeGreaterThan(10);
  });

  it.each(withExamples)('%s parses against its schema', (_name, schema, example) => {
    const result = schema.safeParse(example);
    expect(result.error?.issues ?? []).toEqual([]);
  });
});

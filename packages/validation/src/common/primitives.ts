import { z } from 'zod';

/** RFC 9562 UUID (any version). Primary keys come from PostgreSQL `gen_random_uuid()` (v4). */
export const Uuid = z.uuid().meta({ description: 'UUID', examples: ['3f6c2a9e-8d41-4c1b-9f0a-2b7e5d4c1a90'] });

/** ISO 8601 instant in UTC with a `Z` suffix (API_STANDARDS §8). */
export const Timestamp = z.iso
  .datetime({ offset: false })
  .meta({ description: 'ISO 8601 timestamp in UTC', examples: ['2027-03-01T17:00:00Z'] });

/** Calendar date `YYYY-MM-DD`, e.g. a date of birth. */
export const IsoDate = z.iso.date().meta({ description: 'Calendar date (YYYY-MM-DD)', examples: ['1994-05-17'] });

/** Normalised email: trimmed and lower-cased before validation (BR-ACC-3). */
export const Email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email().max(254))
  .meta({ description: 'Email address (case-insensitive)', examples: ['alex@example.com'] });

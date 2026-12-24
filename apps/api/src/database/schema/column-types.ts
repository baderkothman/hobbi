import { customType } from 'drizzle-orm/pg-core';

/** PostgreSQL full-text vector (D-015); used for generated columns, so it can never drift from its sources. */
export const tsvector = customType<{ data: string }>({ dataType: () => 'tsvector' });

import { z } from 'zod';

export const PAGE_LIMIT_DEFAULT = 20;
export const PAGE_LIMIT_MAX = 100;

/** Cursor pagination query (API_STANDARDS §6). Extend it with endpoint-specific filters. */
export const PageQuery = z.object({
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(PAGE_LIMIT_MAX)
    .default(PAGE_LIMIT_DEFAULT)
    .meta({ description: `Page size (1–${PAGE_LIMIT_MAX}, default ${PAGE_LIMIT_DEFAULT})` }),
  cursor: z
    .string()
    .min(1)
    .max(512)
    .optional()
    .meta({ description: 'Opaque cursor from `page.nextCursor` of the previous page' }),
});
export type PageQuery = z.infer<typeof PageQuery>;

export const PageInfo = z
  .object({
    nextCursor: z.string().nullable(),
    hasMore: z.boolean(),
  })
  .meta({ id: 'PageInfo' });

/**
 * `{ data: T[], page: PageInfo }`. Pass a stable `id` so the response gets a named OpenAPI
 * component, and any other metadata (examples) here: calling `.meta()` again on the result would
 * register a second schema under the same id.
 */
export function paged<T extends z.ZodType>(item: T, id: string, meta: { examples?: unknown[]; description?: string } = {}) {
  return z.object({ data: z.array(item), page: PageInfo }).meta({ id, ...meta });
}

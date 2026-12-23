import { z } from 'zod';
import { Uuid } from './common/primitives.js';

export const CategoryView = z
  .object({
    id: Uuid,
    slug: z.string(),
    name: z.string(),
    parentId: Uuid.nullable(),
    sortOrder: z.int(),
  })
  .meta({
    id: 'CategoryView',
    examples: [
      { id: '6f1c2b0a-3d4e-4f5a-8b6c-7d8e9f0a1b01', slug: 'sports', name: 'Sports', parentId: null, sortOrder: 10 },
    ],
  });
export type CategoryView = z.infer<typeof CategoryView>;

/** Bounded catalogue, so not paginated. */
export const CategoryList = z
  .object({ data: z.array(CategoryView) })
  .meta({
    id: 'CategoryList',
    examples: [
      {
        data: [
          { id: '6f1c2b0a-3d4e-4f5a-8b6c-7d8e9f0a1b01', slug: 'sports', name: 'Sports', parentId: null, sortOrder: 10 },
          { id: '6f1c2b0a-3d4e-4f5a-8b6c-7d8e9f0a1b02', slug: 'outdoors', name: 'Outdoors', parentId: null, sortOrder: 20 },
        ],
      },
    ],
  });
export type CategoryList = z.infer<typeof CategoryList>;

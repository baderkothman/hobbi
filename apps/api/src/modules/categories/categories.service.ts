import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { CategoryView } from '@hobbi/validation';
import { DRIZZLE, type Database } from '../../database/database.module.js';
import { categories } from '../../database/schema/index.js';

const COLUMNS = {
  id: categories.id,
  slug: categories.slug,
  name: categories.name,
  parentId: categories.parentId,
  sortOrder: categories.sortOrder,
};

@Injectable()
export class CategoriesService {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  /** Active categories in display order. */
  async listActive(): Promise<CategoryView[]> {
    return this.db
      .select(COLUMNS)
      .from(categories)
      .where(eq(categories.active, true))
      .orderBy(asc(categories.sortOrder), asc(categories.name));
  }

  /** The ids from `ids` that are active categories. */
  async activeIds(ids: readonly string[]): Promise<Set<string>> {
    if (ids.length === 0) return new Set();
    const rows = await this.db
      .select({ id: categories.id })
      .from(categories)
      .where(and(inArray(categories.id, [...ids]), eq(categories.active, true)));
    return new Set(rows.map((row) => row.id));
  }
}

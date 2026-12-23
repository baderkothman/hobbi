import { Controller, Get } from '@nestjs/common';
import { CategoryList } from '@hobbi/validation';
import { ApiEndpoint } from '../../common/swagger/api-endpoint.decorator.js';
import { CategoriesService } from './categories.service.js';

@Controller({ path: 'categories' })
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Get()
  @ApiEndpoint({
    tag: 'Discovery',
    operationId: 'discovery.listCategories',
    summary: 'List activity categories',
    description:
      'Active categories in display order, for browsing and interests onboarding. The catalogue is bounded, so the list is not paginated. Ids and slugs are stable across environments.',
    auth: 'public',
    access: 'Anyone.',
    success: { status: 200, description: 'Active categories', schema: CategoryList },
  })
  async list(): Promise<CategoryList> {
    return { data: await this.categories.listActive() };
  }
}

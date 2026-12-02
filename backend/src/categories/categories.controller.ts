import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../common/decorators/public.decorator';
import { CategoriesService } from './categories.service';

@ApiTags('Categories')
@Public()
@Controller('categories')
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Get()
  @ApiOperation({ summary: 'Active category tree (nested subcategories) with live listing counts' })
  tree() {
    return this.categories.treeWithCounts();
  }

  @Get(':id/attributes')
  @ApiOperation({ summary: 'Listing attributes for a category, including inherited ones' })
  async attributes(@Param('id', new ParseUUIDPipe()) id: string) {
    const rows = await this.categories.effectiveAttributes(id);
    return rows.map(({ key, label, type, required, options, min, max, unit }) => ({ key, label, type, required, options, min, max, unit }));
  }

  @Get(':slug')
  @ApiOperation({ summary: 'Category by slug with breadcrumbs and children' })
  bySlug(@Param('slug') slug: string) {
    return this.categories.getBySlug(slug);
  }
}

import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { AuthUser, Client, ClientMeta, CurrentUser } from '../common/decorators/current-user.decorator';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { CategoriesService } from './categories.service';
import { CreateAttributeDto, CreateCategoryDto, ReorderCategoriesDto, UpdateAttributeDto, UpdateCategoryDto } from './dto/category.dto';

@ApiTags('Admin / Categories')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('admin/categories')
export class AdminCategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Get() @ApiOperation({ summary: 'All categories incl. inactive, with attributes' })
  list() { return this.categories.adminTree(); }

  @Post() @ApiOperation({ summary: 'Create category or subcategory' }) @ResponseMessage('Category created')
  create(@Body() dto: CreateCategoryDto, @CurrentUser() u: AuthUser, @Client() c: ClientMeta) { return this.categories.create(dto, u.id, c.ip); }

  @Put('order') @HttpCode(200) @ApiOperation({ summary: 'Reorder categories' }) @ResponseMessage('Categories reordered')
  reorder(@Body() dto: ReorderCategoriesDto, @CurrentUser() u: AuthUser, @Client() c: ClientMeta) { return this.categories.reorder(dto, u.id, c.ip); }

  @Patch('attributes/:attributeId') @ApiOperation({ summary: 'Edit an attribute definition' })
  updateAttribute(@Param('attributeId', new ParseUUIDPipe()) id: string, @Body() dto: UpdateAttributeDto, @CurrentUser() u: AuthUser, @Client() c: ClientMeta) { return this.categories.updateAttribute(id, dto, u.id, c.ip); }

  @Delete('attributes/:attributeId') @ApiOperation({ summary: 'Delete an attribute definition (existing listing values are untouched)' }) @ResponseMessage('Attribute deleted')
  removeAttribute(@Param('attributeId', new ParseUUIDPipe()) id: string, @CurrentUser() u: AuthUser, @Client() c: ClientMeta) { return this.categories.removeAttribute(id, u.id, c.ip); }

  @Patch(':id') @ApiOperation({ summary: 'Edit, move, enable/disable a category' })
  update(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: UpdateCategoryDto, @CurrentUser() u: AuthUser, @Client() c: ClientMeta) { return this.categories.update(id, dto, u.id, c.ip); }

  @Delete(':id') @ApiOperation({ summary: 'Soft-delete a category (listings keep their data)' }) @ResponseMessage('Category deleted')
  remove(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() u: AuthUser, @Client() c: ClientMeta) { return this.categories.remove(id, u.id, c.ip); }

  @Post(':id/attributes') @ApiOperation({ summary: 'Add an attribute to a category' }) @ResponseMessage('Attribute created')
  addAttribute(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: CreateAttributeDto, @CurrentUser() u: AuthUser, @Client() c: ClientMeta) { return this.categories.addAttribute(id, dto, u.id, c.ip); }
}

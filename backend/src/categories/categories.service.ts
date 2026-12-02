import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Category, CategoryAttribute, Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { ErrorCode } from '../common/constants/error-codes';
import { slugify } from '../common/utils/slug';
import { PrismaService } from '../database/prisma.service';
import { CacheService } from '../redis/cache.service';
import { AttributeDef, validateAttributeValues } from './attribute-validator';
import { CreateAttributeDto, CreateCategoryDto, ReorderCategoriesDto, UpdateAttributeDto, UpdateCategoryDto } from './dto/category.dto';

const TREE_KEY = 'cache:categories:tree';
const TTL = 300;
const COUNTS_KEY = 'cache:categories:counts';
const COUNTS_TTL = 60;

export interface CategoryNode {
  id: string; name: string; slug: string; description: string | null; icon: string | null; image: string | null;
  sortOrder: number; children: CategoryNode[];
}

export type CountedCategoryNode = Omit<CategoryNode, 'children'> & { listingCount: number; children: CountedCategoryNode[] };

const err = (status: 404 | 409 | 400, message: string, code: ErrorCode) =>
  status === 404 ? new NotFoundException({ message, code }) : status === 409 ? new ConflictException({ message, code }) : new BadRequestException({ message, code });

@Injectable()
export class CategoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly audit: AuditService,
  ) {}

  // ---------- public reads ----------

  /** The tree with the number of live listings in each category, subcategories included. */
  async treeWithCounts(): Promise<CountedCategoryNode[]> {
    const [tree, counts] = await Promise.all([this.tree(), this.liveCounts()]);
    const count = (node: CategoryNode): CountedCategoryNode => {
      const children = node.children.map(count);
      return { ...node, children, listingCount: children.reduce((sum, c) => sum + c.listingCount, counts[node.id] ?? 0) };
    };
    return tree.map(count);
  }

  /** Same visibility rule as search: live listings of sellers who are allowed to be seen. */
  private liveCounts(): Promise<Record<string, number>> {
    return this.cache.getOrSet(COUNTS_KEY, COUNTS_TTL, async () => {
      const rows = await this.prisma.listing.groupBy({
        by: ['categoryId'],
        where: { status: 'ACTIVE', deletedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }], seller: { is: { deletedAt: null, status: { in: ['ACTIVE', 'SUSPENDED'] } } } },
        _count: { _all: true },
      });
      return Object.fromEntries(rows.map((r) => [r.categoryId, r._count._all]));
    });
  }

  /** Active categories as a nested tree. A category under an inactive parent is hidden. Cached. */
  tree(): Promise<CategoryNode[]> {
    return this.cache.getOrSet(TREE_KEY, TTL, async () => {
      const rows = await this.prisma.category.findMany({
        where: { isActive: true, deletedAt: null },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      });
      const nodes = new Map<string, CategoryNode>(
        rows.map((c) => [c.id, { id: c.id, name: c.name, slug: c.slug, description: c.description, icon: c.icon, image: c.image, sortOrder: c.sortOrder, children: [] }]),
      );
      const roots: CategoryNode[] = [];
      for (const c of rows) {
        const node = nodes.get(c.id)!;
        if (!c.parentId) roots.push(node);
        else nodes.get(c.parentId)?.children.push(node);
      }
      return roots;
    });
  }

  async getBySlug(slug: string) {
    const category = await this.prisma.category.findFirst({ where: { slug, isActive: true, deletedAt: null } });
    if (!category) throw err(404, 'Category not found', ErrorCode.NOT_FOUND);
    const chain = await this.chainOrThrow(category.id);
    const children = await this.prisma.category.findMany({
      where: { parentId: category.id, isActive: true, deletedAt: null },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      select: { id: true, name: true, slug: true, icon: true, image: true },
    });
    return {
      id: category.id, name: category.name, slug: category.slug, description: category.description, icon: category.icon, image: category.image,
      breadcrumbs: chain.map((c) => ({ id: c.id, name: c.name, slug: c.slug })),
      children,
    };
  }

  /** Root -> category chain; throws 404 if any ancestor is inactive/deleted. */
  async chainOrThrow(categoryId: string): Promise<Category[]> {
    const chain: Category[] = [];
    const seen = new Set<string>();
    let id: string | null = categoryId;
    while (id) {
      if (seen.has(id)) throw err(400, 'Category hierarchy is corrupted', ErrorCode.BAD_REQUEST);
      seen.add(id);
      const c: Category | null = await this.prisma.category.findFirst({ where: { id, isActive: true, deletedAt: null } });
      if (!c) throw err(404, 'Category not found', ErrorCode.NOT_FOUND);
      chain.unshift(c);
      id = c.parentId;
    }
    return chain;
  }

  /** Attributes for a category including those inherited from ancestors (child overrides same key). */
  async effectiveAttributes(categoryId: string): Promise<CategoryAttribute[]> {
    const chain = await this.chainOrThrow(categoryId);
    const rows = await this.prisma.categoryAttribute.findMany({
      where: { categoryId: { in: chain.map((c) => c.id) } },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
    const depth = new Map(chain.map((c, i) => [c.id, i]));
    const merged = new Map<string, CategoryAttribute>();
    for (const a of [...rows].sort((x, y) => depth.get(x.categoryId)! - depth.get(y.categoryId)!)) merged.set(a.key, a);
    return [...merged.values()].sort((a, b) => a.sortOrder - b.sortOrder);
  }

  async validateAttributes(categoryId: string, values: unknown, requireAll: boolean) {
    return validateAttributeValues((await this.effectiveAttributes(categoryId)) as AttributeDef[], values, requireAll);
  }

  /** Listings must be filed under a leaf category (a subcategory when subcategories exist). */
  async assertAssignable(categoryId: string): Promise<Category> {
    const chain = await this.chainOrThrow(categoryId);
    const hasChildren = await this.prisma.category.count({ where: { parentId: categoryId, isActive: true, deletedAt: null } });
    if (hasChildren) throw new BadRequestException({ message: 'Please choose a subcategory', code: ErrorCode.VALIDATION_ERROR, details: [{ field: 'categoryId', messages: ['Choose a more specific subcategory'] }] });
    return chain[chain.length - 1];
  }

  // ---------- admin ----------

  adminTree() {
    return this.prisma.category.findMany({ where: { deletedAt: null }, orderBy: [{ parentId: 'asc' }, { sortOrder: 'asc' }, { name: 'asc' }], include: { attributes: { orderBy: { sortOrder: 'asc' } } } });
  }

  async create(dto: CreateCategoryDto, actorId: string, ip?: string | null) {
    if (dto.parentId) await this.requireExisting(dto.parentId);
    const slug = await this.uniqueSlug(dto.slug ?? slugify(dto.name, 80), !!dto.slug);
    const created = await this.prisma.category.create({
      data: { name: dto.name, slug, description: dto.description, icon: dto.icon, image: dto.image, parentId: dto.parentId, sortOrder: dto.sortOrder ?? 0, isActive: dto.isActive ?? true },
    });
    await this.changed(actorId, 'category.create', created.id, { name: created.name }, ip);
    return created;
  }

  async update(id: string, dto: UpdateCategoryDto, actorId: string, ip?: string | null) {
    const existing = await this.requireExisting(id);
    if (dto.parentId !== undefined && dto.parentId !== existing.parentId) {
      if (dto.parentId) {
        await this.requireExisting(dto.parentId);
        await this.assertNoCycle(id, dto.parentId);
      }
    }
    if (dto.slug && dto.slug !== existing.slug && (await this.prisma.category.findUnique({ where: { slug: dto.slug } }))) {
      throw err(409, 'Slug already in use', ErrorCode.CONFLICT);
    }
    const updated = await this.prisma.category.update({ where: { id }, data: { ...dto } });
    await this.changed(actorId, 'category.update', id, { fields: Object.keys(dto) }, ip);
    return updated;
  }

  async reorder(dto: ReorderCategoriesDto, actorId: string, ip?: string | null) {
    const found = await this.prisma.category.count({ where: { id: { in: dto.items.map((i) => i.id) }, deletedAt: null } });
    if (found !== new Set(dto.items.map((i) => i.id)).size) throw err(404, 'One or more categories not found', ErrorCode.NOT_FOUND);
    await this.prisma.$transaction(dto.items.map((i) => this.prisma.category.update({ where: { id: i.id }, data: { sortOrder: i.sortOrder } })));
    await this.changed(actorId, 'category.reorder', undefined, { count: dto.items.length }, ip);
  }

  /** Soft delete. Listings keep their category reference, so existing data is preserved. */
  async remove(id: string, actorId: string, ip?: string | null) {
    await this.requireExisting(id);
    if (await this.prisma.category.count({ where: { parentId: id, deletedAt: null } })) {
      throw err(409, 'Category has subcategories. Move or delete them first, or disable this category instead.', ErrorCode.CONFLICT);
    }
    await this.prisma.category.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } });
    await this.changed(actorId, 'category.delete', id, undefined, ip);
  }

  async addAttribute(categoryId: string, dto: CreateAttributeDto, actorId: string, ip?: string | null) {
    await this.requireExisting(categoryId);
    this.assertAttributeShape(dto.type, dto.options, dto.min, dto.max);
    try {
      const created = await this.prisma.categoryAttribute.create({
        data: { categoryId, key: dto.key, label: dto.label, type: dto.type, required: dto.required ?? false, options: dto.options, min: dto.min, max: dto.max, unit: dto.unit, sortOrder: dto.sortOrder ?? 0 },
      });
      await this.changed(actorId, 'category.attribute.create', categoryId, { key: dto.key }, ip);
      return created;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw err(409, `Attribute "${dto.key}" already exists on this category`, ErrorCode.CONFLICT);
      throw e;
    }
  }

  async updateAttribute(attributeId: string, dto: UpdateAttributeDto, actorId: string, ip?: string | null) {
    const attr = await this.prisma.categoryAttribute.findUnique({ where: { id: attributeId } });
    if (!attr) throw err(404, 'Attribute not found', ErrorCode.NOT_FOUND);
    this.assertAttributeShape(attr.type, dto.options ?? (attr.options as string[] | null) ?? undefined, dto.min ?? attr.min ?? undefined, dto.max ?? attr.max ?? undefined);
    const updated = await this.prisma.categoryAttribute.update({ where: { id: attributeId }, data: { ...dto } });
    await this.changed(actorId, 'category.attribute.update', attr.categoryId, { key: attr.key }, ip);
    return updated;
  }

  async removeAttribute(attributeId: string, actorId: string, ip?: string | null) {
    const attr = await this.prisma.categoryAttribute.findUnique({ where: { id: attributeId } });
    if (!attr) throw err(404, 'Attribute not found', ErrorCode.NOT_FOUND);
    await this.prisma.categoryAttribute.delete({ where: { id: attributeId } });
    await this.changed(actorId, 'category.attribute.delete', attr.categoryId, { key: attr.key }, ip);
  }

  // ---------- helpers ----------

  private assertAttributeShape(type: string, options?: string[] | null, min?: number | null, max?: number | null) {
    const bad = (m: string) => new BadRequestException({ message: 'Validation failed', code: ErrorCode.VALIDATION_ERROR, details: [{ field: 'options', messages: [m] }] });
    if (type === 'SELECT' && (!options || options.length === 0)) throw bad('SELECT attributes need at least one option');
    if (type !== 'SELECT' && options && options.length) throw bad('options are only allowed for SELECT attributes');
    if (min != null && max != null && min > max) throw bad('min cannot be greater than max');
  }

  private async requireExisting(id: string) {
    const c = await this.prisma.category.findFirst({ where: { id, deletedAt: null } });
    if (!c) throw err(404, 'Category not found', ErrorCode.NOT_FOUND);
    return c;
  }

  private async assertNoCycle(id: string, newParentId: string) {
    let cursor: string | null = newParentId;
    const seen = new Set<string>();
    while (cursor) {
      if (cursor === id) throw err(400, 'A category cannot be moved under itself or its own descendant', ErrorCode.BAD_REQUEST);
      if (seen.has(cursor)) break;
      seen.add(cursor);
      cursor = (await this.prisma.category.findUnique({ where: { id: cursor }, select: { parentId: true } }))?.parentId ?? null;
    }
  }

  private async uniqueSlug(base: string, explicit: boolean): Promise<string> {
    if (explicit) {
      if (await this.prisma.category.findUnique({ where: { slug: base } })) throw err(409, 'Slug already in use', ErrorCode.CONFLICT);
      return base;
    }
    let slug = base;
    for (let n = 2; await this.prisma.category.findUnique({ where: { slug } }); n++) slug = `${base}-${n}`;
    return slug;
  }

  private async changed(actorId: string, action: string, targetId: string | undefined, metadata: Prisma.InputJsonValue | undefined, ip?: string | null) {
    await this.cache.del(TREE_KEY);
    await this.audit.log({ actorId, action, targetType: 'Category', targetId, metadata, ip });
  }
}

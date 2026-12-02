import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Location, LocationType } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { ErrorCode } from '../common/constants/error-codes';
import { slugify } from '../common/utils/slug';
import { PrismaService } from '../database/prisma.service';
import { CacheService } from '../redis/cache.service';
import { CreateLocationDto, UpdateLocationDto } from './dto/location.dto';

const PREFIX = 'cache:loc:';
const TTL = 3600;
const CHILD_TYPE: Partial<Record<LocationType, LocationType>> = { COUNTRY: 'PROVINCE', PROVINCE: 'CITY', CITY: 'AREA' };

const brief = (l: Pick<Location, 'id' | 'type' | 'name' | 'slug' | 'latitude' | 'longitude'>) => ({
  id: l.id, type: l.type, name: l.name, slug: l.slug, latitude: l.latitude, longitude: l.longitude,
});

@Injectable()
export class LocationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly audit: AuditService,
  ) {}

  /** Active children of `parentId`; with no parent, the provinces of the (single) country. */
  children(parentId?: string) {
    return this.cache.getOrSet(`${PREFIX}children:${parentId ?? 'root'}`, TTL, async () => {
      const where = parentId
        ? { parentId, isActive: true }
        : { type: LocationType.PROVINCE, isActive: true, parent: { type: LocationType.COUNTRY, isActive: true } };
      const rows = await this.prisma.location.findMany({ where, orderBy: { name: 'asc' } });
      return rows.map(brief);
    });
  }

  async getWithPath(id: string) {
    const loc = await this.prisma.location.findFirst({ where: { id, isActive: true } });
    if (!loc) throw new NotFoundException({ message: 'Location not found', code: ErrorCode.NOT_FOUND });
    return { ...brief(loc), path: (await this.path(loc)).map(brief) };
  }

  async search(q: string) {
    const rows = await this.prisma.location.findMany({
      where: { isActive: true, type: { in: ['CITY', 'AREA'] }, name: { contains: q, mode: 'insensitive' } },
      orderBy: [{ type: 'asc' }, { name: 'asc' }],
      take: 20,
      include: { parent: { include: { parent: true } } },
    });
    return rows.map((l) => ({
      ...brief(l),
      label: [l.name, l.type === 'AREA' ? l.parent?.name : l.parent?.name].filter(Boolean).join(', '),
    }));
  }

  /**
   * Validates a listing/profile location: must be an active CITY or AREA whose ancestors are active.
   * Returns the most specific id and its city id.
   */
  async resolveForListing(locationId: string): Promise<{ locationId: string; cityId: string; province: string; city: string; area: string | null }> {
    const loc = await this.prisma.location.findFirst({ where: { id: locationId, isActive: true } });
    const invalid = () => new BadRequestException({ message: 'Validation failed', code: ErrorCode.VALIDATION_ERROR, details: [{ field: 'locationId', messages: ['Choose a valid city or area'] }] });
    if (!loc || (loc.type !== 'CITY' && loc.type !== 'AREA')) throw invalid();
    const path = await this.path(loc);
    if (path.some((p) => !p.isActive)) throw invalid();
    const city = path.find((p) => p.type === 'CITY')!;
    return { locationId: loc.id, cityId: city.id, city: city.name, province: path.find((p) => p.type === 'PROVINCE')?.name ?? '', area: loc.type === 'AREA' ? loc.name : null };
  }

  private async path(loc: Location): Promise<Location[]> {
    const out: Location[] = [loc];
    let parentId = loc.parentId;
    while (parentId && out.length < 6) {
      const p = await this.prisma.location.findUnique({ where: { id: parentId } });
      if (!p) break;
      out.unshift(p);
      parentId = p.parentId;
    }
    return out;
  }

  // ---------- admin ----------

  async create(dto: CreateLocationDto, actorId: string, ip?: string | null) {
    const parent = await this.prisma.location.findUnique({ where: { id: dto.parentId } });
    if (!parent) throw new NotFoundException({ message: 'Parent location not found', code: ErrorCode.NOT_FOUND });
    const type = CHILD_TYPE[parent.type];
    if (!type) throw new BadRequestException({ message: 'Areas cannot have children', code: ErrorCode.BAD_REQUEST });
    const slug = slugify(dto.name);
    if (await this.prisma.location.findUnique({ where: { parentId_slug: { parentId: parent.id, slug } } })) {
      throw new ConflictException({ message: `"${dto.name}" already exists under ${parent.name}`, code: ErrorCode.CONFLICT });
    }
    const created = await this.prisma.location.create({ data: { parentId: parent.id, type, name: dto.name, slug, latitude: dto.latitude, longitude: dto.longitude } });
    await this.changed(actorId, 'location.create', created.id, { name: created.name, type }, ip);
    return created;
  }

  async update(id: string, dto: UpdateLocationDto, actorId: string, ip?: string | null) {
    const existing = await this.prisma.location.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException({ message: 'Location not found', code: ErrorCode.NOT_FOUND });
    const data: Partial<Location> = { ...dto };
    if (dto.name && dto.name !== existing.name) {
      data.slug = slugify(dto.name);
      const clash = await this.prisma.location.findFirst({ where: { parentId: existing.parentId, slug: data.slug, NOT: { id } } });
      if (clash) throw new ConflictException({ message: 'A sibling location with this name exists', code: ErrorCode.CONFLICT });
    }
    const updated = await this.prisma.location.update({ where: { id }, data });
    await this.changed(actorId, 'location.update', id, { fields: Object.keys(dto) }, ip);
    return updated;
  }

  private async changed(actorId: string, action: string, targetId: string, metadata: Record<string, string | string[]>, ip?: string | null) {
    await this.cache.delByPrefix(PREFIX);
    await this.audit.log({ actorId, action, targetType: 'Location', targetId, metadata, ip });
  }
}

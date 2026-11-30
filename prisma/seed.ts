import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import { slugify } from '../src/common/utils/slug';
import { CATEGORIES } from './seed-data/categories';
import { PROVINCES } from './seed-data/locations';

const prisma = new PrismaClient();

async function seedSuperAdmin() {
  const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!email || !password) {
    console.log('SEED_ADMIN_EMAIL/SEED_ADMIN_PASSWORD not set; skipping super admin');
    return;
  }
  if (password.length < 12) throw new Error('SEED_ADMIN_PASSWORD must be at least 12 characters');
  const passwordHash = await argon2.hash(password, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
  await prisma.user.upsert({
    where: { email },
    update: {},
    create: { fullName: 'Super Admin', email, passwordHash, role: 'SUPER_ADMIN', emailVerifiedAt: new Date() },
  });
  console.log(`Super admin ensured: ${email}`);
}

/** Idempotent: re-running never duplicates or overwrites admin edits (existing rows are left untouched). */
async function seedCategories() {
  let order = 0;
  for (const c of CATEGORIES) {
    const slug = slugify(c.name, 80);
    const root = await prisma.category.upsert({ where: { slug }, update: {}, create: { name: c.name, slug, icon: c.icon, sortOrder: order++ * 10 } });
    let childOrder = 0;
    for (const child of c.children) {
      const childSlug = slugify(child, 80);
      await prisma.category.upsert({ where: { slug: childSlug }, update: {}, create: { name: child, slug: childSlug, parentId: root.id, sortOrder: childOrder++ * 10 } });
    }
    let attrOrder = 0;
    for (const a of c.attributes ?? []) {
      await prisma.categoryAttribute.upsert({
        where: { categoryId_key: { categoryId: root.id, key: a.key } },
        update: {},
        create: { categoryId: root.id, key: a.key, label: a.label, type: a.type, required: a.required ?? false, options: a.options, min: a.min, max: a.max, unit: a.unit, sortOrder: attrOrder++ * 10 },
      });
    }
  }
  console.log(`Categories ensured: ${await prisma.category.count()}`);
}

async function ensureLocation(parentId: string | null, type: 'COUNTRY' | 'PROVINCE' | 'CITY' | 'AREA', name: string, lat?: number, lng?: number) {
  const slug = slugify(name);
  const existing = await prisma.location.findFirst({ where: { parentId, slug } });
  if (existing) return existing;
  return prisma.location.create({ data: { parentId, type, name, slug, latitude: lat, longitude: lng } });
}

async function seedLocations() {
  const pakistan = await ensureLocation(null, 'COUNTRY', 'Pakistan', 30.3753, 69.3451);
  for (const p of PROVINCES) {
    const province = await ensureLocation(pakistan.id, 'PROVINCE', p.name);
    for (const c of p.cities) {
      const city = await ensureLocation(province.id, 'CITY', c.name, c.lat, c.lng);
      for (const a of c.areas ?? []) await ensureLocation(city.id, 'AREA', a);
    }
  }
  console.log(`Locations ensured: ${await prisma.location.count()}`);
}

async function main() {
  await seedSuperAdmin();
  await seedCategories();
  await seedLocations();
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

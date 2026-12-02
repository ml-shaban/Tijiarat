import { bearer, createTestApp, resetState, signup, TestCtx } from './helpers';
import { CategoriesService } from '../src/categories/categories.service';

describe('Categories & locations (e2e)', () => {
  let ctx: TestCtx;
  let admin: Awaited<ReturnType<typeof signup>>;
  const A = () => bearer(admin.token);

  beforeAll(async () => void (ctx = await createTestApp()));
  beforeEach(async () => {
    await resetState(ctx);
    admin = await signup(ctx, { role: 'ADMIN' });
  });
  afterAll(() => ctx.app.close());

  const mkCategory = async (body: object) => (await ctx.http().post('/api/v1/admin/categories').set(A()).send(body).expect(201)).body.data;

  describe('categories', () => {
    it('creates nested categories with generated unique slugs and serves a public tree', async () => {
      const vehicles = await mkCategory({ name: 'Vehicles', sortOrder: 2 });
      const cars = await mkCategory({ name: 'Cars', parentId: vehicles.id });
      const dup = await mkCategory({ name: 'Vehicles', sortOrder: 3 });
      expect(vehicles.slug).toBe('vehicles');
      expect(dup.slug).toBe('vehicles-2');
      await mkCategory({ name: 'Property', sortOrder: 1 });

      const tree = (await ctx.http().get('/api/v1/categories').expect(200)).body.data;
      expect(tree.map((c: any) => c.name)).toEqual(['Property', 'Vehicles', 'Vehicles']);
      expect(tree.find((c: any) => c.id === vehicles.id).children[0].id).toBe(cars.id);
    });

    it('invalidates the cached tree on admin changes', async () => {
      await mkCategory({ name: 'Books' });
      await ctx.http().get('/api/v1/categories').expect(200); // primes cache
      await mkCategory({ name: 'Animals' });
      const tree = (await ctx.http().get('/api/v1/categories')).body.data;
      expect(tree.map((c: any) => c.name).sort()).toEqual(['Animals', 'Books']);
    });

    it('hides disabled categories and their descendants, and 404s their slug', async () => {
      const parent = await mkCategory({ name: 'Services' });
      await mkCategory({ name: 'Plumbing', parentId: parent.id });
      await ctx.http().patch(`/api/v1/admin/categories/${parent.id}`).set(A()).send({ isActive: false }).expect(200);
      expect((await ctx.http().get('/api/v1/categories')).body.data).toEqual([]);
      await ctx.http().get('/api/v1/categories/plumbing').expect(404);
    });

    it('returns category by slug with breadcrumbs and children', async () => {
      const p = await mkCategory({ name: 'Property' });
      const h = await mkCategory({ name: 'Houses', parentId: p.id });
      await mkCategory({ name: 'Farm Houses', parentId: h.id });
      const res = (await ctx.http().get('/api/v1/categories/houses').expect(200)).body.data;
      expect(res.breadcrumbs.map((b: any) => b.slug)).toEqual(['property', 'houses']);
      expect(res.children.map((c: any) => c.slug)).toEqual(['farm-houses']);
    });

    it('prevents cycles, slug clashes, and deleting parents; soft-deletes leaves', async () => {
      const a = await mkCategory({ name: 'Cat A' });
      const b = await mkCategory({ name: 'Cat B', parentId: a.id });
      const c = await mkCategory({ name: 'Cat C', parentId: b.id });
      await ctx.http().patch(`/api/v1/admin/categories/${a.id}`).set(A()).send({ parentId: c.id }).expect(400);
      await ctx.http().patch(`/api/v1/admin/categories/${a.id}`).set(A()).send({ parentId: a.id }).expect(400);
      await ctx.http().patch(`/api/v1/admin/categories/${c.id}`).set(A()).send({ slug: 'cat-a' }).expect(409);
      await ctx.http().delete(`/api/v1/admin/categories/${a.id}`).set(A()).expect(409);
      await ctx.http().delete(`/api/v1/admin/categories/${c.id}`).set(A()).expect(200);
      expect(await ctx.prisma.category.findUnique({ where: { id: c.id } })).toMatchObject({ isActive: false });
      await ctx.http().get('/api/v1/categories/cat-c').expect(404);
    });

    it('reorders categories', async () => {
      const x = await mkCategory({ name: 'Cat X', sortOrder: 1 });
      const y = await mkCategory({ name: 'Cat Y', sortOrder: 2 });
      await ctx.http().put('/api/v1/admin/categories/order').set(A()).send({ items: [{ id: x.id, sortOrder: 9 }, { id: y.id, sortOrder: 1 }] }).expect(200);
      expect((await ctx.http().get('/api/v1/categories')).body.data.map((c: any) => c.name)).toEqual(['Cat Y', 'Cat X']);
    });

    describe('attributes', () => {
      it('defines, inherits, overrides, and validates attributes', async () => {
        const root = await mkCategory({ name: 'Vehicles' });
        const cars = await mkCategory({ name: 'Cars', parentId: root.id });
        const add = (id: string, body: object) => ctx.http().post(`/api/v1/admin/categories/${id}/attributes`).set(A()).send(body);
        await add(root.id, { key: 'year', label: 'Year', type: 'NUMBER', required: true, min: 1950, max: 2030 }).expect(201);
        await add(root.id, { key: 'fuel', label: 'Fuel', type: 'SELECT', options: ['Petrol', 'Diesel'], sortOrder: 5 }).expect(201);
        await add(cars.id, { key: 'fuel', label: 'Fuel type', type: 'SELECT', options: ['Petrol', 'CNG'], sortOrder: 5 }).expect(201);

        const attrs = (await ctx.http().get(`/api/v1/categories/${cars.id}/attributes`).expect(200)).body.data;
        expect(attrs.map((a: any) => a.key)).toEqual(['year', 'fuel']);
        expect(attrs.find((a: any) => a.key === 'fuel').options).toEqual(['Petrol', 'CNG']); // child overrides

        const svc = ctx.app.get(CategoriesService);
        await expect(svc.validateAttributes(cars.id, { year: 2020, fuel: 'CNG' }, true)).resolves.toEqual({ year: 2020, fuel: 'CNG' });
        await expect(svc.validateAttributes(cars.id, { fuel: 'Diesel' }, false)).rejects.toThrow();
        await expect(svc.validateAttributes(cars.id, { fuel: 'CNG' }, true)).rejects.toThrow(); // missing required year
      });

      it('rejects malformed attribute definitions and duplicates', async () => {
        const c = await mkCategory({ name: 'Any' });
        const add = (body: object) => ctx.http().post(`/api/v1/admin/categories/${c.id}/attributes`).set(A()).send(body);
        await add({ key: 'Bad Key', label: 'x', type: 'TEXT' }).expect(400);
        await add({ key: 'sel', label: 'x', type: 'SELECT' }).expect(400);
        await add({ key: 'txt', label: 'x', type: 'TEXT', options: ['a'] }).expect(400);
        await add({ key: 'num', label: 'x', type: 'NUMBER', min: 10, max: 1 }).expect(400);
        await add({ key: 'ok', label: 'x', type: 'TEXT' }).expect(201);
        await add({ key: 'ok', label: 'x', type: 'TEXT' }).expect(409);
      });

      it('updates and deletes attributes', async () => {
        const c = await mkCategory({ name: 'Any' });
        const attr = (await ctx.http().post(`/api/v1/admin/categories/${c.id}/attributes`).set(A()).send({ key: 'k', label: 'K', type: 'TEXT' })).body.data;
        await ctx.http().patch(`/api/v1/admin/categories/attributes/${attr.id}`).set(A()).send({ label: 'Renamed', required: true }).expect(200);
        expect((await ctx.http().get(`/api/v1/categories/${c.id}/attributes`)).body.data[0]).toMatchObject({ label: 'Renamed', required: true });
        await ctx.http().delete(`/api/v1/admin/categories/attributes/${attr.id}`).set(A()).expect(200);
        expect((await ctx.http().get(`/api/v1/categories/${c.id}/attributes`)).body.data).toEqual([]);
      });
    });

    it('enforces RBAC on category management and records audit logs', async () => {
      const user = await signup(ctx);
      const mod = await signup(ctx, { role: 'MODERATOR' });
      await ctx.http().post('/api/v1/admin/categories').send({ name: 'Nope' }).expect(401);
      await ctx.http().post('/api/v1/admin/categories').set(bearer(user.token)).send({ name: 'Nope' }).expect(403);
      await ctx.http().post('/api/v1/admin/categories').set(bearer(mod.token)).send({ name: 'Nope' }).expect(403);
      const c = await mkCategory({ name: 'Audited' });
      const logs = await ctx.prisma.adminAuditLog.findMany({ where: { action: 'category.create' } });
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({ actorId: admin.id, targetId: c.id, targetType: 'Category' });
    });

    it('rejects unknown fields (mass assignment)', async () => {
      await ctx.http().post('/api/v1/admin/categories').set(A()).send({ name: 'X', deletedAt: new Date() }).expect(400);
    });
  });

  describe('locations', () => {
    let pakistan: { id: string };
    beforeEach(async () => {
      pakistan = await ctx.prisma.location.create({ data: { type: 'COUNTRY', name: 'Pakistan', slug: 'pakistan' } });
    });
    const mk = async (parentId: string, name: string, extra: object = {}) => (await ctx.http().post('/api/v1/admin/locations').set(A()).send({ parentId, name, ...extra }).expect(201)).body.data;

    it('builds Province > City > Area, deriving types, and lists them publicly', async () => {
      const punjab = await mk(pakistan.id, 'Punjab');
      const lahore = await mk(punjab.id, 'Lahore', { latitude: 31.52, longitude: 74.35 });
      const johar = await mk(lahore.id, 'Johar Town');
      expect([punjab.type, lahore.type, johar.type]).toEqual(['PROVINCE', 'CITY', 'AREA']);

      expect((await ctx.http().get('/api/v1/locations').expect(200)).body.data.map((l: any) => l.name)).toEqual(['Punjab']);
      expect((await ctx.http().get(`/api/v1/locations?parentId=${punjab.id}`)).body.data.map((l: any) => l.name)).toEqual(['Lahore']);
      const detail = (await ctx.http().get(`/api/v1/locations/${johar.id}`).expect(200)).body.data;
      expect(detail.path.map((p: any) => p.name)).toEqual(['Pakistan', 'Punjab', 'Lahore', 'Johar Town']);
    });

    it('rejects areas with children, duplicates, bad coordinates, and non-admins', async () => {
      const punjab = await mk(pakistan.id, 'Punjab');
      const lahore = await mk(punjab.id, 'Lahore');
      const johar = await mk(lahore.id, 'Johar Town');
      await ctx.http().post('/api/v1/admin/locations').set(A()).send({ parentId: johar.id, name: 'Block A' }).expect(400);
      await ctx.http().post('/api/v1/admin/locations').set(A()).send({ parentId: punjab.id, name: 'lahore' }).expect(409);
      await ctx.http().post('/api/v1/admin/locations').set(A()).send({ parentId: punjab.id, name: 'Faisalabad', latitude: 999 }).expect(400);
      const user = await signup(ctx);
      await ctx.http().post('/api/v1/admin/locations').set(bearer(user.token)).send({ parentId: punjab.id, name: 'Multan' }).expect(403);
    });

    it('searches cities and areas by name', async () => {
      const punjab = await mk(pakistan.id, 'Punjab');
      const lahore = await mk(punjab.id, 'Lahore');
      await mk(lahore.id, 'Johar Town');
      const res = (await ctx.http().get('/api/v1/locations/search?q=joh').expect(200)).body.data;
      expect(res).toHaveLength(1);
      expect(res[0].label).toBe('Johar Town, Lahore');
      await ctx.http().get('/api/v1/locations/search?q=j').expect(400);
    });

    it('hides disabled locations and invalidates cache', async () => {
      const punjab = await mk(pakistan.id, 'Punjab');
      await ctx.http().get('/api/v1/locations'); // prime
      await ctx.http().patch(`/api/v1/admin/locations/${punjab.id}`).set(A()).send({ isActive: false }).expect(200);
      expect((await ctx.http().get('/api/v1/locations')).body.data).toEqual([]);
      await ctx.http().get(`/api/v1/locations/${punjab.id}`).expect(404);
    });
  });
});

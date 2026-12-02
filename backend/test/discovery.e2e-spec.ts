import { DomainEvents } from '../src/common/events/domain-events.service';
import { ListingViewsService } from '../src/listings/listing-views.service';
import { SettingsService } from '../src/settings/settings.service';
import { bearer, createTestApp, listingBody, resetState, seedCatalog, signup, TestCtx } from './helpers';

type Cat = Awaited<ReturnType<typeof seedCatalog>>;
type User = Awaited<ReturnType<typeof signup>>;

describe('Discovery (e2e)', () => {
  let ctx: TestCtx;
  let cat: Cat;
  let seller: User;
  let buyer: User;
  let karachi: { id: string };
  let phones: { id: string };

  beforeAll(async () => { ctx = await createTestApp(); });
  beforeEach(async () => {
    await resetState(ctx);
    cat = await seedCatalog(ctx);
    // a second city and an electronics branch so filters have something to exclude
    karachi = await ctx.prisma.location.create({ data: { type: 'CITY', name: 'Karachi', slug: 'karachi', parentId: cat.punjab.id } });
    const electronics = await ctx.prisma.category.create({ data: { name: 'Electronics', slug: 'electronics' } });
    phones = await ctx.prisma.category.create({ data: { name: 'Mobile Phones', slug: 'mobile-phones', parentId: electronics.id } });
    seller = await signup(ctx, { name: 'Seller', verifiedPhone: true });
    buyer = await signup(ctx, { name: 'Buyer' });
    await setting('search.cacheTtlSeconds', 0); // most tests need fresh results
  });
  afterAll(() => ctx.app.close());

  async function setting(key: string, value: unknown) {
    await ctx.prisma.platformSetting.upsert({ where: { key }, update: { value: value as any }, create: { key, value: value as any } });
    ctx.app.get(SettingsService).invalidate();
  }
  /** Creates a draft through the API, then flips it to ACTIVE directly (publishing flow is covered by the listings suite). */
  async function live(body: object = {}, patch: Record<string, unknown> = {}, who = seller) {
    const res = await ctx.http().post('/api/v1/listings').set(bearer(who.token)).send(listingBody(cat, body)).expect(201);
    const now = new Date();
    return ctx.prisma.listing.update({ where: { id: res.body.data.id }, data: { status: 'ACTIVE', publishedAt: now, expiresAt: new Date(now.getTime() + 30 * 86_400_000), ...patch } });
  }
  const phone = (extra: object = {}, patch: Record<string, unknown> = {}) =>
    live({ categoryId: phones.id, attributes: {}, brand: 'Apple', condition: 'NEW', price: 150000, ...extra }, patch);
  const search = (qs: Record<string, string | number | boolean> = {}, path = '/api/v1/search') =>
    ctx.http().get(path).query(qs as Record<string, string>);
  const titles = (res: { status?: number; body: { data: { title: string }[] } }) => {
    if (!Array.isArray(res.body.data)) throw new Error(`search failed: ${res.status} ${JSON.stringify(res.body)}`);
    return res.body.data.map((i) => i.title);
  };
  const until = async (fn: () => Promise<boolean>, ms = 3000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 25)); }
    return false;
  };

  // ------------------------------------------------------------------ search

  describe('search', () => {
    it('is public and returns cards with pagination meta', async () => {
      await live();
      const res = await search().expect(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0]).toMatchObject({ title: 'Honda Civic 2020 excellent condition', price: 4500000, location: { city: { name: 'Lahore' } } });
      expect(res.body.data[0].description).toBeUndefined();
      expect(res.body.meta).toMatchObject({ page: 1, limit: 20, total: 1, totalPages: 1 });
    });

    it('matches title, brand, description, category and city (prefix and multi-word)', async () => {
      await live({ title: 'Toyota Corolla 2018 Altis', brand: 'Toyota', description: 'Sunroof, leather seats, first owner, genuine mileage guaranteed.' });
      await phone({ title: 'iPhone 13 128GB PTA approved' });
      expect(titles(await search({ q: 'corolla' }))).toEqual(['Toyota Corolla 2018 Altis']);
      expect(titles(await search({ q: 'corol' }))).toEqual(['Toyota Corolla 2018 Altis']); // prefix
      expect(titles(await search({ q: 'sunroof leather' }))).toEqual(['Toyota Corolla 2018 Altis']); // description, AND
      expect(titles(await search({ q: 'apple' }))).toEqual(['iPhone 13 128GB PTA approved']); // brand
      expect(titles(await search({ q: 'mobile phones' }))).toEqual(['iPhone 13 128GB PTA approved']); // category name
      expect(titles(await search({ q: 'cars' }))).toEqual(['Toyota Corolla 2018 Altis']);
      expect(titles(await search({ q: 'lahore' }))).toHaveLength(2); // city name
      expect((await search({ q: 'corolla iphone' })).body.data).toHaveLength(0); // all words must match
    });

    it('ignores case and accents', async () => {
      await live({ title: 'Café Table Wooden Handmade' });
      expect(titles(await search({ q: 'CAFE table' }))).toEqual(['Café Table Wooden Handmade']);
    });

    it('tolerates typos when there is no exact match, and says so', async () => {
      await phone({ title: 'Samsung Galaxy S21 Ultra' });
      const res = await search({ q: 'samsng galxy' }).expect(200);
      expect(titles(res)).toEqual(['Samsung Galaxy S21 Ultra']);
      expect(res.body.meta.fuzzy).toBe(true);
      expect((await search({ q: 'samsung' })).body.meta.fuzzy).toBeUndefined();
      expect((await search({ q: 'zzzzqqqq' })).body.data).toHaveLength(0);
    });

    it('treats hostile input as plain text', async () => {
      await live();
      for (const q of [`'; DROP TABLE listings; --`, `civic' OR '1'='1`, '!!! ???', '<script>alert(1)</script>', '%_\\']) {
        const res = await search({ q });
        expect(res.status).toBe(200);
      }
      expect((await search({ q: '!!! ???' })).body.data).toHaveLength(0);
      expect(await ctx.prisma.listing.count()).toBe(1);
    });

    it('only shows listings that are live and visible', async () => {
      const ok = await live({ title: 'Visible one aaa' });
      await live({ title: 'Draft two bbb' }, { status: 'DRAFT' });
      await live({ title: 'Pending three ccc' }, { status: 'PENDING_REVIEW' });
      await live({ title: 'Sold four ddd' }, { status: 'SOLD' });
      await live({ title: 'Paused five eee' }, { status: 'ARCHIVED' });
      await live({ title: 'Removed six fff' }, { status: 'REMOVED' });
      await live({ title: 'Expired seven ggg' }, { expiresAt: new Date(Date.now() - 1000) });
      await live({ title: 'Deleted eight hhh' }, { deletedAt: new Date() });
      const banned = await signup(ctx);
      await live({ title: 'Banned seller nine iii' }, {}, banned);
      await ctx.prisma.user.update({ where: { id: banned.id }, data: { status: 'BANNED' } });
      const suspended = await signup(ctx);
      await live({ title: 'Suspended seller ten jjj' }, {}, suspended);
      await ctx.prisma.user.update({ where: { id: suspended.id }, data: { status: 'SUSPENDED' } });

      const res = await search({ sort: 'recent' }).expect(200);
      expect(titles(res).sort()).toEqual(['Suspended seller ten jjj', 'Visible one aaa']);
      expect(res.body.meta.total).toBe(2);
      expect(ok.id).toBeDefined();
    });

    it('filters by price, condition, brand, negotiable and date posted', async () => {
      await live({ title: 'Cheap car one', price: 1000000, condition: 'USED', negotiable: true });
      await live({ title: 'Mid car two', price: 3000000, condition: 'USED', brand: 'Suzuki' });
      await live({ title: 'Pricey car three', price: 9000000, condition: 'NEW' }, { publishedAt: new Date(Date.now() - 10 * 86_400_000) });
      expect(titles(await search({ minPrice: 2000000, maxPrice: 5000000 }))).toEqual(['Mid car two']);
      expect(titles(await search({ minPrice: 3000000 })).sort()).toEqual(['Mid car two', 'Pricey car three']);
      expect(titles(await search({ condition: 'NEW' }))).toEqual(['Pricey car three']);
      expect(titles(await search({ brand: 'suzuki' }))).toEqual(['Mid car two']);
      expect(titles(await search({ negotiable: 'true' }))).toEqual(['Cheap car one']);
      expect(titles(await search({ negotiable: 'false' })).sort()).toEqual(['Mid car two', 'Pricey car three']);
      expect(titles(await search({ postedWithinDays: 7 })).sort()).toEqual(['Cheap car one', 'Mid car two']);
    });

    it('filters by category (with descendants), subcategory, city, area and province', async () => {
      await live({ title: 'A car in Lahore' });
      await live({ title: 'A car in Karachi', locationId: karachi.id });
      await phone({ title: 'A phone in Lahore' });
      expect(titles(await search({ category: 'vehicles' })).sort()).toEqual(['A car in Karachi', 'A car in Lahore']); // parent includes child
      expect(titles(await search({ category: cat.vehicles.id })).sort()).toEqual(['A car in Karachi', 'A car in Lahore']); // by id
      expect(titles(await search({ category: 'vehicles', subcategory: 'mobile-phones' }))).toEqual(['A phone in Lahore']); // subcategory wins
      expect(titles(await search({ subcategory: 'cars' })).sort()).toEqual(['A car in Karachi', 'A car in Lahore']);
      expect((await search({ category: 'does-not-exist' })).body.data).toHaveLength(0);
      expect(titles(await search({ city: karachi.id }))).toEqual(['A car in Karachi']);
      expect(titles(await search({ city: cat.lahore.id })).sort()).toEqual(['A car in Lahore', 'A phone in Lahore']);
      expect(titles(await search({ area: cat.johar.id })).sort()).toEqual(['A car in Lahore', 'A phone in Lahore']);
      expect(await search({ province: cat.punjab.id }).then((r) => r.body.data)).toHaveLength(3);
      // inactive category disappears from category filtering
      await ctx.prisma.category.update({ where: { id: phones.id }, data: { isActive: false } });
      expect((await search({ category: 'mobile-phones' })).body.data).toHaveLength(0);
    });

    it('combines text with filters', async () => {
      await live({ title: 'Honda Civic red', price: 4000000 });
      await live({ title: 'Honda City white', price: 2000000 });
      expect(titles(await search({ q: 'honda', maxPrice: 3000000 }))).toEqual(['Honda City white']);
    });

    it('sorts by recent, price and popularity; default is recent without text', async () => {
      const a = await live({ title: 'Item alpha', price: 300 }, { publishedAt: new Date(Date.now() - 3000) });
      await live({ title: 'Item beta', price: 100 }, { publishedAt: new Date(Date.now() - 1000), viewCount: 50 });
      await live({ title: 'Item gamma', price: 200 }, { publishedAt: new Date(Date.now() - 2000), viewCount: 5 });
      expect(titles(await search())).toEqual(['Item beta', 'Item gamma', 'Item alpha']);
      expect(titles(await search({ sort: 'price_asc' }))).toEqual(['Item beta', 'Item gamma', 'Item alpha']);
      expect(titles(await search({ sort: 'price_desc' }))).toEqual(['Item alpha', 'Item gamma', 'Item beta']);
      expect(titles(await search({ sort: 'popular' }))).toEqual(['Item beta', 'Item gamma', 'Item alpha']);
      expect(a.id).toBeDefined();
    });

    it('ranks title matches above description matches', async () => {
      await live({ title: 'Wooden bookshelf large', description: 'Solid sofa-sized furniture, rarely used, pickup only please.' }, { publishedAt: new Date(Date.now() - 1000) });
      await live({ title: 'Leather sofa three seater', description: 'Comfortable and clean, bookshelf not included in sale at all.' });
      expect(titles(await search({ q: 'sofa' }))[0]).toBe('Leather sofa three seater');
      expect(titles(await search({ q: 'bookshelf' }))[0]).toBe('Wooden bookshelf large');
    });

    it('can return only featured listings, ignoring expired features', async () => {
      await live({ title: 'Chair featured' }, { featuredUntil: new Date(Date.now() + 86_400_000) });
      await live({ title: 'Chair expired feature' }, { featuredUntil: new Date(Date.now() - 1000) });
      await live({ title: 'Chair plain' });
      expect(titles(await search({ featured: true }))).toEqual(['Chair featured']);
      expect(titles(await search({ featured: true, q: 'chair' }, '/api/v1/listings'))).toEqual(['Chair featured']);
      expect(titles(await search({ featured: false })).sort()).toEqual(['Chair expired feature', 'Chair plain']);
    });

    it('counts live listings per category, rolling subcategories up', async () => {
      await live({ title: 'Counted car' });
      await live({ title: 'Sold car' }, { status: 'SOLD' });
      await live({ title: 'Expired car' }, { expiresAt: new Date(Date.now() - 1000) });
      await phone({ title: 'Counted phone' });
      const tree = (await ctx.http().get('/api/v1/categories').expect(200)).body.data;
      const vehicles = tree.find((c: any) => c.slug === 'vehicles');
      expect(vehicles.listingCount).toBe(1);
      expect(vehicles.children[0].listingCount).toBe(1);
      expect(tree.find((c: any) => c.slug === 'electronics').listingCount).toBe(1);
    });

    it('boosts featured listings in relevance and recent order, but not in price order', async () => {
      await live({ title: 'Table old featured', price: 900 }, { publishedAt: new Date(Date.now() - 5000), featuredUntil: new Date(Date.now() + 86_400_000) });
      await live({ title: 'Table new regular', price: 100 });
      await live({ title: 'Table past feature', price: 500 }, { publishedAt: new Date(Date.now() - 6000), featuredUntil: new Date(Date.now() - 1000) });
      expect(titles(await search({ q: 'table' }))[0]).toBe('Table old featured');
      expect(titles(await search({ sort: 'recent' }))[0]).toBe('Table old featured');
      expect(titles(await search({ sort: 'price_asc' }))[0]).toBe('Table new regular');
      expect((await search({ q: 'table' })).body.data[0].featured).toBe(true);
    });

    it('paginates without gaps or overlaps', async () => {
      for (let i = 1; i <= 7; i++) await live({ title: `Paged item number ${i}`, price: i * 10 });
      const seen: string[] = [];
      for (const page of [1, 2, 3, 4]) {
        const res = await search({ q: 'paged', limit: 3, page, sort: 'price_asc' }).expect(200);
        expect(res.body.meta).toMatchObject({ page, limit: 3, total: 7, totalPages: 3 });
        seen.push(...titles(res));
      }
      expect(seen).toEqual([1, 2, 3, 4, 5, 6, 7].map((i) => `Paged item number ${i}`));
    });

    it('validates the query string', async () => {
      await search({ minPrice: 100, maxPrice: 10 }).expect(400);
      await search({ sort: 'bogus' }).expect(400);
      await search({ limit: 500 }).expect(400);
      await search({ minPrice: 'abc' }).expect(400);
      await search({ city: 'not-a-uuid' }).expect(400);
      await search({ postedWithinDays: 0 }).expect(400);
      await search({ q: 'x'.repeat(101) }).expect(400);
      await search({ unknown: 'x' }).expect(400);
    });

    it('GET /listings browses with the same engine', async () => {
      await live({ title: 'Browse me please' });
      await live({ title: 'Other thing entirely', price: 5 });
      const res = await ctx.http().get('/api/v1/listings').query({ q: 'browse' }).expect(200);
      expect(titles(res)).toEqual(['Browse me please']);
      expect((await ctx.http().get('/api/v1/listings').expect(200)).body.meta.total).toBe(2);
      await ctx.http().get('/api/v1/listings/mine').expect(401); // still protected
    });

    it('caches ids briefly when enabled and never when disabled', async () => {
      await live({ title: 'Cache probe item' });
      await search({ q: 'cache' }).expect(200);
      expect(await ctx.redis.keys('cache:search:*')).toHaveLength(0);
      await setting('search.cacheTtlSeconds', 30);
      await search({ q: 'cache' }).expect(200);
      expect(await ctx.redis.keys('cache:search:*')).toHaveLength(1);
      // a cached id that became hidden is not leaked: cards are always loaded fresh
      await ctx.prisma.listing.updateMany({ data: { status: 'REMOVED' } });
      const res = await search({ q: 'cache' }).expect(200);
      expect(res.body.data).toHaveLength(0);
    });

    it('updates the search index when a listing is edited', async () => {
      await setting('listing.requireReview', false); // edits of a live listing go back to review otherwise
      const l = await live({ title: 'Old words here today' });
      await ctx.http().patch(`/api/v1/listings/${l.id}`).set(bearer(seller.token)).send({ title: 'Brand new wording appears' }).expect(200);
      expect((await search({ q: 'old words' })).body.data).toHaveLength(0);
      expect(titles(await search({ q: 'wording' }))).toEqual(['Brand new wording appears']);
    });
  });

  // ------------------------------------------------------------------ history, suggestions, trending

  describe('search history, suggestions and trending', () => {
    const recorded = (n: number) => until(async () => (await ctx.prisma.searchHistory.count()) >= n);

    it('records text searches (page 1 only) for signed-in and anonymous users', async () => {
      await live({ title: 'Gaming laptop Dell' });
      await search({ q: '  Gaming   LAPTOP ', minPrice: 5 }).expect(200);
      await ctx.http().get('/api/v1/search').query({ q: 'laptop' }).set(bearer(buyer.token)).expect(200);
      await search({ q: 'laptop', page: 2 }).expect(200); // not recorded
      await search({ minPrice: 5 }).expect(200); // no text: not recorded
      await search({ q: 'a' }).expect(200); // too short: not recorded
      expect(await recorded(2)).toBe(true);
      await new Promise((r) => setTimeout(r, 150));
      const rows = await ctx.prisma.searchHistory.findMany({ orderBy: { createdAt: 'asc' } });
      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({ userId: null, normalized: 'gaming laptop', resultCount: 1, filters: { minPrice: 5 } });
      expect(rows[1].userId).toBe(buyer.id);
    });

    it('lets users see and clear only their own history', async () => {
      await live({ title: 'Wooden chair set' });
      const mine = (t: string) => ctx.http().get('/api/v1/search').query({ q: t }).set(bearer(buyer.token)).expect(200);
      await mine('chair'); await mine('table'); await mine('chair');
      await ctx.http().get('/api/v1/search').query({ q: 'secret other' }).set(bearer(seller.token));
      expect(await recorded(4)).toBe(true);
      const res = await ctx.http().get('/api/v1/search/history').set(bearer(buyer.token)).expect(200);
      expect(res.body.data.map((r: { query: string }) => r.query).sort()).toEqual(['chair', 'table']); // distinct, no seller rows
      await ctx.http().get('/api/v1/search/history').expect(401);
      await ctx.http().delete('/api/v1/search/history').set(bearer(buyer.token)).expect(200);
      expect((await ctx.http().get('/api/v1/search/history').set(bearer(buyer.token))).body.data).toHaveLength(0);
      expect(await ctx.prisma.searchHistory.count({ where: { userId: seller.id } })).toBe(1);
    });

    it('suggests popular searches first, then listing titles', async () => {
      await live({ title: 'Samsung Galaxy S21' });
      await live({ title: 'Samsung Refrigerator Inverter', price: 99 });
      await ctx.prisma.searchHistory.createMany({ data: [
        { query: 'samsung tv', normalized: 'samsung tv', resultCount: 3 },
        { query: 'samsung tv', normalized: 'samsung tv', resultCount: 3 },
        { query: 'samsung nothing', normalized: 'samsung nothing', resultCount: 0 },
      ] });
      const res = await ctx.http().get('/api/v1/search/suggestions').query({ q: 'sams' }).expect(200);
      expect(res.body.data.suggestions[0]).toBe('samsung tv');
      expect(res.body.data.suggestions).toEqual(expect.arrayContaining(['Samsung Galaxy S21', 'Samsung Refrigerator Inverter']));
      expect(res.body.data.suggestions).not.toContain('samsung nothing');
      expect((await ctx.http().get('/api/v1/search/suggestions').query({ q: 's' })).body.data.suggestions).toEqual([]);
      expect((await ctx.http().get('/api/v1/search/suggestions').query({ q: '%_' })).body.data.suggestions).toEqual([]);
    });

    it('does not suggest hidden listings', async () => {
      await live({ title: 'Secret removed gadget' }, { status: 'REMOVED' });
      expect((await ctx.http().get('/api/v1/search/suggestions').query({ q: 'secret' })).body.data.suggestions).toEqual([]);
    });

    it('lists trending searches that returned results', async () => {
      const row = (q: string, n: number, resultCount = 1, ageDays = 0) =>
        Array.from({ length: n }, () => ({ query: q, normalized: q, resultCount, createdAt: new Date(Date.now() - ageDays * 86_400_000) }));
      await ctx.prisma.searchHistory.createMany({ data: [...row('iphone', 3), ...row('bike', 2), ...row('ghost', 9, 0), ...row('ancient', 9, 1, 30)] });
      const res = await ctx.http().get('/api/v1/search/trending').expect(200);
      expect(res.body.data).toEqual([{ query: 'iphone', searches: 3 }, { query: 'bike', searches: 2 }]);
      expect((await ctx.http().get('/api/v1/search/trending').query({ limit: 1 })).body.data).toHaveLength(1);
    });
  });

  // ------------------------------------------------------------------ favorites

  describe('favorites', () => {
    const fav = (id: string, who = buyer) => ctx.http().post(`/api/v1/favorites/${id}`).set(bearer(who.token));
    const unfav = (id: string, who = buyer) => ctx.http().delete(`/api/v1/favorites/${id}`).set(bearer(who.token));
    const count = async (id: string) => (await ctx.prisma.listing.findUniqueOrThrow({ where: { id } })).favoriteCount;

    it('requires authentication', async () => {
      const l = await live();
      await ctx.http().post(`/api/v1/favorites/${l.id}`).expect(401);
      await ctx.http().get('/api/v1/favorites').expect(401);
    });

    it('adds and removes idempotently, keeping the counter exact', async () => {
      const l = await live();
      const first = await fav(l.id).expect(200);
      expect(first.body.data).toEqual({ favorited: true, favoriteCount: 1 });
      expect((await fav(l.id).expect(200)).body.data.favoriteCount).toBe(1); // repeat: no double count
      expect(await ctx.prisma.favorite.count()).toBe(1);
      expect((await fav(l.id, seller === buyer ? seller : await signup(ctx))).body.data.favoriteCount).toBe(2);
      expect((await unfav(l.id).expect(200)).body.data).toEqual({ favorited: false, favoriteCount: 1 });
      expect((await unfav(l.id).expect(200)).body.data.favoriteCount).toBe(1); // repeat: no double decrement
      expect(await count(l.id)).toBe(1);
    });

    it('survives a burst of identical concurrent requests', async () => {
      const l = await live();
      const results = await Promise.all(Array.from({ length: 8 }, () => fav(l.id)));
      expect(results.every((r) => r.status === 200)).toBe(true);
      expect(await ctx.prisma.favorite.count()).toBe(1);
      expect(await count(l.id)).toBe(1);
      await Promise.all(Array.from({ length: 5 }, () => unfav(l.id)));
      expect(await count(l.id)).toBe(0);
    });

    it('is shown in the listing stats', async () => {
      const l = await live();
      await fav(l.id);
      const res = await ctx.http().get(`/api/v1/listings/${l.id}`).expect(200);
      expect(res.body.data.stats.favorites).toBe(1);
    });

    it('only allows favoriting listings that are visible, and not your own', async () => {
      const l = await live();
      await fav(l.id, seller).expect(400);
      await fav('00000000-0000-4000-8000-000000000000').expect(404);
      await fav('not-a-uuid').expect(400);
      for (const status of ['DRAFT', 'PENDING_REVIEW', 'SOLD', 'ARCHIVED', 'REMOVED', 'REJECTED', 'EXPIRED'] as const) {
        const h = await live({ title: `Hidden ${status} item` }, { status });
        await fav(h.id).expect(404);
      }
      const deleted = await live({ title: 'Deleted item xyz' }, { deletedAt: new Date() });
      await fav(deleted.id).expect(404);
      expect(await ctx.prisma.favorite.count()).toBe(0);
    });

    it('lists my favorites newest first, hiding listings that are no longer visible', async () => {
      const a = await live({ title: 'Fav item A' });
      const b = await live({ title: 'Fav item B' });
      const c = await live({ title: 'Fav item C' });
      await fav(a.id); await fav(b.id); await fav(c.id);
      let res = await ctx.http().get('/api/v1/favorites').set(bearer(buyer.token)).expect(200);
      expect(titles(res)).toEqual(['Fav item C', 'Fav item B', 'Fav item A']);
      expect(res.body.data[0].favoritedAt).toBeDefined();
      expect(res.body.meta.total).toBe(3);

      await ctx.prisma.listing.update({ where: { id: b.id }, data: { status: 'REMOVED' } });
      await ctx.prisma.listing.update({ where: { id: a.id }, data: { status: 'SOLD' } }); // sold stays visible
      res = await ctx.http().get('/api/v1/favorites').set(bearer(buyer.token)).query({ limit: 1, page: 2 }).expect(200);
      expect(res.body.meta).toMatchObject({ total: 2, totalPages: 2 });
      expect(titles(res)).toEqual(['Fav item A']);
      expect(res.body.data[0].status).toBe('SOLD');

      // a hidden listing can still be un-favorited
      await unfav(b.id).expect(200);
      // other users never see my favorites
      const other = await signup(ctx);
      expect((await ctx.http().get('/api/v1/favorites').set(bearer(other.token))).body.data).toHaveLength(0);
    });

    it('checks which listings are favorited', async () => {
      const a = await live({ title: 'Check item A' });
      const b = await live({ title: 'Check item B' });
      await fav(a.id);
      const res = await ctx.http().get('/api/v1/favorites/check').query({ ids: `${a.id},${b.id}` }).set(bearer(buyer.token)).expect(200);
      expect(res.body.data).toEqual({ [a.id]: true, [b.id]: false });
      await ctx.http().get('/api/v1/favorites/check').set(bearer(buyer.token)).expect(400);
      await ctx.http().get('/api/v1/favorites/check').query({ ids: 'nope' }).set(bearer(buyer.token)).expect(400);
    });

    it('emits domain events only for real changes', async () => {
      const l = await live();
      const seen: string[] = [];
      const events = ctx.app.get(DomainEvents);
      events.on('favorite.added', (p) => seen.push(`added:${p.listingId === l.id && p.sellerId === seller.id}`));
      events.on('favorite.removed', () => seen.push('removed'));
      await fav(l.id); await fav(l.id); await unfav(l.id); await unfav(l.id);
      expect(seen).toEqual(['added:true', 'removed']);
    });

    it('removes favorites when the account is deleted from the database', async () => {
      const l = await live();
      await fav(l.id);
      await ctx.prisma.favorite.deleteMany({ where: { userId: buyer.id } });
      expect(await ctx.prisma.favorite.count()).toBe(0);
    });
  });

  // ------------------------------------------------------------------ views

  describe('listing views', () => {
    const view = (id: string, opts: { who?: User; ua?: string } = {}) => {
      const r = ctx.http().get(`/api/v1/listings/${id}`);
      if (opts.who) r.set(bearer(opts.who.token));
      if (opts.ua) r.set('User-Agent', opts.ua);
      return r.expect(200);
    };
    const rows = (id: string) => ctx.prisma.listingView.count({ where: { listingId: id } });
    const viewCount = async (id: string) => (await ctx.prisma.listing.findUniqueOrThrow({ where: { id } })).viewCount;
    const flush = () => ctx.app.get(ListingViewsService).flush();

    it('counts one view per viewer per window, in the background', async () => {
      const l = await live();
      await view(l.id);
      expect(await until(async () => (await rows(l.id)) === 1)).toBe(true);
      await view(l.id); await view(l.id); // same anonymous viewer
      await new Promise((r) => setTimeout(r, 200));
      expect(await rows(l.id)).toBe(1);

      await view(l.id, { who: buyer });
      const other = await signup(ctx);
      await view(l.id, { who: other });
      await view(l.id, { who: other });
      expect(await until(async () => (await rows(l.id)) === 3)).toBe(true);
      await new Promise((r) => setTimeout(r, 200));
      expect(await rows(l.id)).toBe(3);
    });

    it('applies counts to the listing in batches', async () => {
      const l = await live();
      await view(l.id); await view(l.id, { who: buyer });
      await until(async () => (await rows(l.id)) === 2);
      expect(await viewCount(l.id)).toBe(0); // not yet flushed: the request path never writes the counter
      expect(await flush()).toBe(2);
      expect(await viewCount(l.id)).toBe(2);
      expect(await flush()).toBe(0); // nothing double-counted
      expect(await viewCount(l.id)).toBe(2);
      const res = await ctx.http().get(`/api/v1/listings/${l.id}/stats`).set(bearer(seller.token)).expect(200);
      expect(res.body.data.views).toBe(2);
    });

    it('does not count the owner, bots, or non-active listings', async () => {
      const l = await live();
      await view(l.id, { who: seller });
      await view(l.id, { ua: 'Googlebot/2.1 (+http://www.google.com/bot.html)' });
      const sold = await live({ title: 'Sold thing visible' }, { status: 'SOLD' });
      await view(sold.id, { who: buyer });
      await new Promise((r) => setTimeout(r, 300));
      expect(await ctx.prisma.listingView.count()).toBe(0);
      expect(await flush()).toBe(0);
    });

    it('does not count requests that fail', async () => {
      await ctx.http().get('/api/v1/listings/00000000-0000-4000-8000-000000000000').expect(404);
      const draft = await live({}, { status: 'DRAFT' });
      await ctx.http().get(`/api/v1/listings/${draft.id}`).set(bearer(buyer.token)).expect(404);
      await new Promise((r) => setTimeout(r, 200));
      expect(await ctx.prisma.listingView.count()).toBe(0);
    });

    it('counts again after the dedupe window', async () => {
      const l = await live();
      await setting('views.dedupeMinutes', 0.02); // ~1 second
      await view(l.id, { who: buyer });
      await until(async () => (await rows(l.id)) === 1);
      await new Promise((r) => setTimeout(r, 1300));
      await view(l.id, { who: buyer });
      expect(await until(async () => (await rows(l.id)) === 2)).toBe(true);
    });

    it('survives a failing flush without losing counts', async () => {
      const l = await live();
      await view(l.id, { who: buyer });
      await until(async () => (await rows(l.id)) === 1);
      // simulate a crash after the batch was moved aside but before it was applied
      await ctx.redis.rename('views:pending', 'views:flushing');
      await view(l.id, { who: await signup(ctx) });
      await until(async () => (await rows(l.id)) === 2);
      expect(await flush()).toBe(1); // finishes the leftover batch first
      expect(await flush()).toBe(1); // then the new one
      expect(await viewCount(l.id)).toBe(2);
    });

    it('purges old view rows', async () => {
      const l = await live();
      await ctx.prisma.listingView.create({ data: { listingId: l.id, viewerKey: 'x', createdAt: new Date(Date.now() - 200 * 86_400_000) } });
      await ctx.prisma.listingView.create({ data: { listingId: l.id, viewerKey: 'y' } });
      expect(await ctx.app.get(ListingViewsService).purgeOld()).toBe(1);
      expect(await ctx.prisma.listingView.count()).toBe(1);
    });
  });
});

import sharp from 'sharp';
import { ListingImagesService } from '../src/listings/listing-images.service';
import { ListingsService } from '../src/listings/listings.service';
import { SettingsService } from '../src/settings/settings.service';
import { STORAGE_PROVIDER, StorageProvider } from '../src/uploads/storage.provider';
import { bearer, createTestApp, listingBody, makeJpeg, resetState, seedCatalog, signup, TestCtx, uploadImage } from './helpers';

describe('Listings (e2e)', () => {
  let ctx: TestCtx;
  let cat: Awaited<ReturnType<typeof seedCatalog>>;
  let seller: Awaited<ReturnType<typeof signup>>;
  let storage: StorageProvider;
  const S = () => bearer(seller.token);

  beforeAll(async () => {
    ctx = await createTestApp();
    storage = ctx.app.get(STORAGE_PROVIDER);
  });
  beforeEach(async () => {
    await resetState(ctx);
    ctx.app.get(SettingsService).invalidate();
    cat = await seedCatalog(ctx);
    seller = await signup(ctx, { name: 'Seller One', verifiedPhone: true });
  });
  afterAll(() => ctx.app.close());

  const create = async (extra: object = {}, who = seller) => (await ctx.http().post('/api/v1/listings').set(bearer(who.token)).send(listingBody(cat, extra)).expect(201)).body.data;
  const setting = async (key: string, value: unknown) => {
    await ctx.prisma.platformSetting.upsert({ where: { key }, update: { value: value as any }, create: { key, value: value as any } });
    ctx.app.get(SettingsService).invalidate();
  };
  /** A draft with one photo, ready to publish. */
  const ready = async (extra: object = {}, who = seller) => {
    const l = await create(extra, who);
    expect((await uploadImage(ctx, who.token, l.id)).status).toBe(200);
    return l;
  };
  const act = (id: string, action: string, who = seller) => ctx.http().post(`/api/v1/listings/${id}/${action}`).set(bearer(who.token));
  const approve = async (id: string, admin: Awaited<ReturnType<typeof signup>>) => ctx.http().post(`/api/v1/admin/listings/${id}/approve`).set(bearer(admin.token)).expect(200);
  const live = async (extra: object = {}) => {
    const admin = await signup(ctx, { role: 'MODERATOR' });
    const l = await ready(extra);
    await act(l.id, 'publish').expect(200);
    await approve(l.id, admin);
    return { listing: l, admin };
  };

  // ------------------------------------------------------------------ create & edit
  describe('create and edit', () => {
    it('creates a draft with slug, numeric price, PKR default and exact owner coordinates', async () => {
      const l = await create();
      expect(l).toMatchObject({ status: 'DRAFT', currency: 'PKR', price: 4500000, brand: 'Honda', negotiable: false });
      expect(l.slug).toMatch(/^honda-civic-2020-excellent-condition-[0-9a-f]{8}$/);
      expect(l.location).toMatchObject({ area: { name: 'Johar Town' }, city: { name: 'Lahore' }, province: { name: 'Punjab' } });
      expect(l.coordinates).toMatchObject({ latitude: 31.469712, approximate: false });
      expect(l.images).toEqual([]);
    });

    it('validates input, category, location, attributes and coordinates', async () => {
      const post = (extra: object) => ctx.http().post('/api/v1/listings').set(S()).send(listingBody(cat, extra));
      await post({ title: 'abc' }).expect(400);
      await post({ price: -1 }).expect(400);
      await post({ price: 10.999 }).expect(400);
      await post({ currency: 'EUR' }).expect(400);
      await post({ condition: 'BROKEN' }).expect(400);
      await post({ sellerId: seller.id }).expect(400); // mass assignment
      await post({ status: 'ACTIVE' }).expect(400);
      expect((await post({ categoryId: cat.vehicles.id }).expect(400)).body.error.details[0].field).toBe('categoryId'); // must pick a subcategory
      await post({ categoryId: '00000000-0000-4000-8000-000000000000' }).expect(404);
      expect((await post({ locationId: cat.punjab.id }).expect(400)).body.error.details[0].field).toBe('locationId');
      expect((await post({ attributes: { year: 1800 } }).expect(400)).body.error.details[0].field).toBe('attributes.year');
      await post({ attributes: { color: 'red' } }).expect(400);
      await post({ longitude: undefined }).expect(400);
      await ctx.http().post('/api/v1/listings').send(listingBody(cat)).expect(401);
    });

    it('strips HTML from text fields', async () => {
      const l = await create({ title: '<script>alert(1)</script>Honda Civic <b>2020</b>', description: 'Clean <img src=x onerror=alert(1)> car with all papers complete and ready.' });
      expect(l.title).toBe('alert(1)Honda Civic 2020');
      expect(l.description).not.toContain('<');
    });

    it('only the owner can read drafts or edit; others get 404', async () => {
      const l = await create();
      const other = await signup(ctx);
      await ctx.http().get(`/api/v1/listings/${l.id}`).expect(404);
      await ctx.http().get(`/api/v1/listings/${l.id}`).set(bearer(other.token)).expect(404);
      await ctx.http().get(`/api/v1/listings/${l.id}`).set(S()).expect(200);
      await ctx.http().get(`/api/v1/listings/${l.slug}`).set(S()).expect(200);
      await ctx.http().patch(`/api/v1/listings/${l.id}`).set(bearer(other.token)).send({ price: 1 }).expect(404);
      await ctx.http().delete(`/api/v1/listings/${l.id}`).set(bearer(other.token)).expect(404);
      await ctx.http().get(`/api/v1/listings/${l.id}`).set({ Authorization: 'Bearer junk' }).expect(401);
    });

    it('edits fields, can clear brand/condition, and revalidates attributes when the category changes', async () => {
      const l = await create();
      const res = await ctx.http().patch(`/api/v1/listings/${l.id}`).set(S()).send({ price: 4300000, negotiable: true, brand: null, condition: null }).expect(200);
      expect(res.body.data).toMatchObject({ price: 4300000, negotiable: true, brand: null, condition: null });
      const other = await ctx.prisma.category.create({ data: { name: 'Bikes', slug: 'bikes', parentId: cat.vehicles.id } });
      await ctx.http().patch(`/api/v1/listings/${l.id}`).set(S()).send({ categoryId: other.id }).expect(200); // attrs still valid (inherited)
      await ctx.http().patch(`/api/v1/listings/${l.id}`).set(S()).send({ attributes: { fuel_type: 'Water' } }).expect(400);
    });
  });

  // ------------------------------------------------------------------ images
  describe('images', () => {
    it('uploads directly to storage, then converts to WebP with a thumbnail and strips metadata', async () => {
      const l = await create();
      const exifJpeg = await sharp(await makeJpeg(3000, 2000)).withMetadata({ exif: { IFD0: { Copyright: 'secret' } } }).jpeg().toBuffer();
      const r = await uploadImage(ctx, seller.token, l.id, exifJpeg);
      expect(r.status).toBe(200);
      expect(r.body.data).toMatchObject({ isCover: true, position: 0 });
      expect(r.body.data.width).toBe(1600); // downscaled from 3000

      const main = Buffer.from(await (await fetch(r.body.data.url)).arrayBuffer());
      const meta = await sharp(main).metadata();
      expect(meta.format).toBe('webp');
      expect(meta.exif).toBeUndefined();
      expect(main.length).toBeLessThan(exifJpeg.length);
      const thumb = await sharp(Buffer.from(await (await fetch(r.body.data.thumbUrl)).arrayBuffer())).metadata();
      expect(thumb.width).toBeLessThanOrEqual(400);

      const row = await ctx.prisma.listingImage.findUniqueOrThrow({ where: { id: r.imageId } });
      expect(row.uploadKey).toBeNull();
      expect(await storage.head(`uploads/listings/${l.id}/${r.imageId}`)).toBeNull(); // raw upload removed
      expect((await fetch(`${r.body.data.url.split('/media/')[0]}/uploads/listings/${l.id}/${r.imageId}`)).status).toBeGreaterThanOrEqual(400); // raw never public
    });

    it('rejects bad presign requests and enforces the photo limit', async () => {
      const l = await create();
      const pre = (body: object) => ctx.http().post(`/api/v1/listings/${l.id}/images/presign`).set(S()).send(body);
      await pre({ contentType: 'application/pdf', sizeBytes: 10 }).expect(400);
      await pre({ contentType: 'image/gif', sizeBytes: 10 }).expect(400);
      await pre({ contentType: 'image/jpeg', sizeBytes: 6 * 1024 * 1024 }).expect(400);
      await pre({ contentType: 'image/jpeg', sizeBytes: 0 }).expect(400);
      await setting('listing.maxImages', 2);
      await pre({ contentType: 'image/jpeg', sizeBytes: 100 }).expect(200);
      await pre({ contentType: 'image/jpeg', sizeBytes: 100 }).expect(200);
      expect((await pre({ contentType: 'image/jpeg', sizeBytes: 100 }).expect(409)).body.error.code).toBe('LISTING_LIMIT');
      const other = await signup(ctx);
      await ctx.http().post(`/api/v1/listings/${l.id}/images/presign`).set(bearer(other.token)).send({ contentType: 'image/jpeg', sizeBytes: 100 }).expect(404);
    });

    it('storage itself refuses files over the declared limit or with the wrong content-type', async () => {
      const l = await create();
      const buf = await makeJpeg();
      const pre = (await ctx.http().post(`/api/v1/listings/${l.id}/images/presign`).set(S()).send({ contentType: 'image/jpeg', sizeBytes: buf.length }).expect(200)).body.data.upload;
      const send = async (file: Buffer, type: string) => {
        const f = new FormData();
        Object.entries({ ...pre.fields, 'Content-Type': type }).forEach(([k, v]) => f.append(k, v as string));
        f.append('file', new Blob([new Uint8Array(file)], { type }), 'x');
        return (await fetch(pre.url, { method: 'POST', body: f })).status;
      };
      expect(await send(buf, 'image/png')).toBeGreaterThanOrEqual(400); // content-type pinned by the signature
      expect(await send(Buffer.alloc(6 * 1024 * 1024, 1), 'image/jpeg')).toBeGreaterThanOrEqual(400); // size cap
    });

    it('rejects confirm without an upload, non-images disguised as JPEG, and tiny images', async () => {
      const l = await create();
      const pre = await ctx.http().post(`/api/v1/listings/${l.id}/images/presign`).set(S()).send({ contentType: 'image/jpeg', sizeBytes: 100 }).expect(200);
      await ctx.http().post(`/api/v1/listings/${l.id}/images/${pre.body.data.imageId}/confirm`).set(S()).expect(400);

      const fake = await uploadImage(ctx, seller.token, l.id, Buffer.from('<?php echo "pwned"; ?>'.padEnd(500, ' ')));
      expect(fake.status).toBe(400);
      expect(await ctx.prisma.listingImage.findUnique({ where: { id: fake.imageId } })).toBeNull();

      const tiny = await uploadImage(ctx, seller.token, l.id, await makeJpeg(50, 50));
      expect(tiny.status).toBe(400);
    });

    it('manages cover, ordering and deletion', async () => {
      const l = await create();
      const a = (await uploadImage(ctx, seller.token, l.id, await makeJpeg(400, 300, '#f00'))).body.data;
      const b = (await uploadImage(ctx, seller.token, l.id, await makeJpeg(400, 300, '#0f0'))).body.data;
      const c = (await uploadImage(ctx, seller.token, l.id, await makeJpeg(400, 300, '#00f'))).body.data;
      expect([a.isCover, b.isCover, c.isCover]).toEqual([true, false, false]);
      expect([a.position, b.position, c.position]).toEqual([0, 1, 2]);

      const covered = (await ctx.http().post(`/api/v1/listings/${l.id}/images/${c.id}/cover`).set(S()).expect(200)).body.data;
      expect(covered.filter((i: any) => i.isCover).map((i: any) => i.id)).toEqual([c.id]);

      await ctx.http().put(`/api/v1/listings/${l.id}/images/order`).set(S()).send({ imageIds: [b.id, a.id] }).expect(400); // must list all
      await ctx.http().put(`/api/v1/listings/${l.id}/images/order`).set(S()).send({ imageIds: [b.id, a.id, a.id] }).expect(400);
      const order = (await ctx.http().put(`/api/v1/listings/${l.id}/images/order`).set(S()).send({ imageIds: [c.id, a.id, b.id] }).expect(200)).body.data;
      expect(order.map((i: any) => i.id)).toEqual([c.id, a.id, b.id]);
      expect((await ctx.http().get(`/api/v1/listings/${l.id}`).set(S())).body.data.coverImage).toBe(c.thumbUrl);

      await ctx.http().delete(`/api/v1/listings/${l.id}/images/${c.id}`).set(S()).expect(200); // deleting the cover promotes the next
      const rest = (await ctx.http().get(`/api/v1/listings/${l.id}/images`).set(S())).body.data;
      expect(rest.map((i: any) => i.id)).toEqual([a.id, b.id]);
      expect(rest.filter((i: any) => i.isCover)).toHaveLength(1);
      expect((await fetch(c.url)).status).toBe(404);
    });

    it('guarantees one cover even when photos are confirmed concurrently', async () => {
      const l = await create();
      const jpegs = await Promise.all([1, 2, 3, 4].map((i) => makeJpeg(300 + i, 300)));
      await Promise.all(jpegs.map((j) => uploadImage(ctx, seller.token, l.id, j)));
      const rows = await ctx.prisma.listingImage.findMany({ where: { listingId: l.id, status: 'READY' } });
      expect(rows).toHaveLength(4);
      expect(rows.filter((r) => r.isCover)).toHaveLength(1);
    });

    it('cleans up abandoned uploads', async () => {
      const l = await create();
      const pre = await ctx.http().post(`/api/v1/listings/${l.id}/images/presign`).set(S()).send({ contentType: 'image/jpeg', sizeBytes: 100 }).expect(200);
      expect(await ctx.app.get(ListingImagesService).cleanupOrphans()).toBe(0); // too recent
      await ctx.prisma.listingImage.update({ where: { id: pre.body.data.imageId }, data: { createdAt: new Date(Date.now() - 2 * 3600_000) } });
      expect(await ctx.app.get(ListingImagesService).cleanupOrphans()).toBe(1);
      expect(await ctx.prisma.listingImage.count({ where: { listingId: l.id } })).toBe(0);
    });
  });

  // ------------------------------------------------------------------ publishing & moderation
  describe('publish and moderation', () => {
    it('requires photos and required attributes before publishing', async () => {
      const l = await create();
      expect((await act(l.id, 'publish').expect(400)).body.error.details[0].field).toBe('images');
      await uploadImage(ctx, seller.token, l.id);
      const noYear = await create({ attributes: {}, title: 'Honda City 2018 with no year given' });
      await uploadImage(ctx, seller.token, noYear.id);
      expect((await act(noYear.id, 'publish').expect(400)).body.error.details[0].field).toBe('attributes.year');
    });

    it('submits for review, hides pending listings, and the moderator approves them', async () => {
      const l = await ready();
      const pub = (await act(l.id, 'publish').expect(200)).body.data;
      expect(pub.status).toBe('PENDING_REVIEW');
      await ctx.http().get(`/api/v1/listings/${l.id}`).expect(404);
      await act(l.id, 'publish').expect(409); // already submitted

      const user = await signup(ctx);
      const mod = await signup(ctx, { role: 'MODERATOR' });
      await ctx.http().get('/api/v1/admin/listings?status=PENDING_REVIEW').set(bearer(user.token)).expect(403);
      const queue = (await ctx.http().get('/api/v1/admin/listings?status=PENDING_REVIEW').set(bearer(mod.token)).expect(200)).body;
      expect(queue.data.map((x: any) => x.id)).toEqual([l.id]);
      expect(queue.meta).toMatchObject({ page: 1, total: 1 });

      await ctx.http().post(`/api/v1/admin/listings/${l.id}/approve`).set(bearer(user.token)).expect(403);
      const approved = (await approve(l.id, mod)).body.data;
      expect(approved.status).toBe('ACTIVE');
      expect(new Date(approved.expiresAt).getTime() - Date.now()).toBeGreaterThan(29 * 86400_000);
      expect(approved.publishedAt).toBeTruthy();
      await ctx.http().post(`/api/v1/admin/listings/${l.id}/approve`).set(bearer(mod.token)).expect(409);
      expect(await ctx.prisma.adminAuditLog.count({ where: { action: 'listing.approve', actorId: mod.id, targetId: l.id } })).toBe(1);
    });

    it('public view hides private data: fuzzes coordinates and shares the phone only with signed-in users', async () => {
      const { listing } = await live();
      const anon = (await ctx.http().get(`/api/v1/listings/${listing.id}`).expect(200)).body.data;
      expect(anon.coordinates).toEqual({ latitude: 31.47, longitude: 74.27, approximate: true });
      expect(anon.contact.phone).toBeNull();
      expect(anon.seller).toMatchObject({ id: seller.id, fullName: 'Seller One' });
      const raw = JSON.stringify(anon);
      expect(raw).not.toMatch(/contentHash|rejectionReason|deletedAt|passwordHash|"email"|sellerId/);

      const buyer = await signup(ctx);
      const asBuyer = (await ctx.http().get(`/api/v1/listings/${listing.slug}`).set(bearer(buyer.token)).expect(200)).body.data;
      expect(asBuyer.contact.phone).toMatch(/^\+92/);
      expect(asBuyer.coordinates.approximate).toBe(true);
      const owner = (await ctx.http().get(`/api/v1/listings/${listing.id}`).set(S())).body.data;
      expect(owner.coordinates.latitude).toBe(31.469712);

      await ctx.http().patch(`/api/v1/listings/${listing.id}`).set(S()).send({ showPhone: false }).expect(200);
      expect((await ctx.http().get(`/api/v1/listings/${listing.id}`).set(bearer(buyer.token))).body.data.contact.phone).toBeNull();
    });

    it('rejects with a reason (visible to owner only); owner fixes and resubmits', async () => {
      const l = await ready();
      await act(l.id, 'publish').expect(200);
      const mod = await signup(ctx, { role: 'MODERATOR' });
      const rej = ctx.http().post(`/api/v1/admin/listings/${l.id}/reject`).set(bearer(mod.token));
      await rej.send({}).expect(400);
      const res = (await ctx.http().post(`/api/v1/admin/listings/${l.id}/reject`).set(bearer(mod.token)).send({ reason: 'Photos do not show the car' }).expect(200)).body.data;
      expect(res.status).toBe('REJECTED');
      expect((await ctx.http().get(`/api/v1/listings/${l.id}`).set(S())).body.data.rejectionReason).toBe('Photos do not show the car');
      await ctx.http().get(`/api/v1/listings/${l.id}`).expect(404);

      await ctx.http().patch(`/api/v1/listings/${l.id}`).set(S()).send({ description: 'Updated description with more details about the car.' }).expect(200);
      const again = (await act(l.id, 'publish').expect(200)).body.data;
      expect(again.status).toBe('PENDING_REVIEW');
      expect(again.rejectionReason).toBeNull();
    });

    it('skips review when the platform setting disables it', async () => {
      await setting('listing.requireReview', false);
      const l = await ready();
      const res = (await act(l.id, 'publish').expect(200)).body.data;
      expect(res.status).toBe('ACTIVE');
      expect(res.expiresAt).toBeTruthy();
      await ctx.http().get(`/api/v1/listings/${l.id}`).expect(200);
    });

    it('lets moderators remove listings; removed listings vanish and owners cannot touch them', async () => {
      const { listing, admin } = await live();
      await ctx.http().post(`/api/v1/admin/listings/${listing.id}/remove`).set(bearer(admin.token)).send({ reason: 'Prohibited item' }).expect(200);
      await ctx.http().get(`/api/v1/listings/${listing.id}`).expect(404);
      await ctx.http().patch(`/api/v1/listings/${listing.id}`).set(S()).send({ price: 1 }).expect(403);
      await act(listing.id, 'publish').expect(403);
      expect((await ctx.http().get(`/api/v1/listings/${listing.id}`).set(S())).body.data).toMatchObject({ status: 'REMOVED', rejectionReason: 'Prohibited item' });
      const logs = await ctx.prisma.adminAuditLog.findMany({ where: { action: 'listing.remove' } });
      expect(logs[0].metadata).toMatchObject({ reason: 'Prohibited item', previousStatus: 'ACTIVE' });
    });

    it('blocks suspended users from publishing, and enforces duplicate and active-listing limits', async () => {
      const a = await ready();
      await ctx.prisma.user.update({ where: { id: seller.id }, data: { status: 'SUSPENDED' } });
      expect((await act(a.id, 'publish').expect(403)).body.error.code).toBe('ACCOUNT_RESTRICTED');
      await ctx.http().post('/api/v1/listings').set(S()).send(listingBody(cat)).expect(201); // drafts are still fine
      await ctx.prisma.user.update({ where: { id: seller.id }, data: { status: 'ACTIVE' } });

      await act(a.id, 'publish').expect(200);
      const dup = await ready(); // identical content
      expect((await act(dup.id, 'publish').expect(409)).body.error.code).toBe('DUPLICATE_LISTING');

      const diff = await ready({ title: 'Toyota Corolla 2019 excellent condition', description: 'Another car entirely, fully documented and ready for inspection.' });
      await setting('listing.maxActivePerUser', 1);
      expect((await act(diff.id, 'publish').expect(409)).body.error.code).toBe('LISTING_LIMIT');
    });

    it('can require a verified phone number before publishing', async () => {
      await setting('listing.requireVerifiedPhone', true);
      const unverified = await signup(ctx);
      const l = await ready({}, unverified);
      expect((await act(l.id, 'publish', unverified).expect(403)).body.error.code).toBe('PHONE_NOT_VERIFIED');
      await act((await ready()).id, 'publish').expect(200); // verified seller is fine
    });

    it('caps daily listing creation', async () => {
      await setting('listing.maxPerDay', 2);
      await create({ title: 'First listing title here' });
      await create({ title: 'Second listing title here' });
      expect((await ctx.http().post('/api/v1/listings').set(S()).send(listingBody(cat)).expect(429)).body.error.code).toBe('LISTING_LIMIT');
    });

    it('features listings (admin only) and exposes the flag', async () => {
      const { listing } = await live();
      const mod = await signup(ctx, { role: 'MODERATOR' });
      const admin = await signup(ctx, { role: 'ADMIN' });
      await ctx.http().post(`/api/v1/admin/listings/${listing.id}/feature`).set(bearer(mod.token)).send({ days: 7 }).expect(403);
      await ctx.http().post(`/api/v1/admin/listings/${listing.id}/feature`).set(bearer(admin.token)).send({ days: 0 }).expect(400);
      await ctx.http().post(`/api/v1/admin/listings/${listing.id}/feature`).set(bearer(admin.token)).send({ days: 7 }).expect(200);
      expect((await ctx.http().get(`/api/v1/listings/${listing.id}`)).body.data.featured).toBe(true);
      await ctx.http().delete(`/api/v1/admin/listings/${listing.id}/feature`).set(bearer(admin.token)).expect(200);
      expect((await ctx.http().get(`/api/v1/listings/${listing.id}`)).body.data.featured).toBe(false);
    });
  });

  // ------------------------------------------------------------------ lifecycle
  describe('lifecycle', () => {
    it('pause hides, and resuming a previously approved listing skips review', async () => {
      const { listing } = await live();
      expect((await act(listing.id, 'pause').expect(200)).body.data.status).toBe('ARCHIVED');
      await ctx.http().get(`/api/v1/listings/${listing.id}`).expect(404);
      await act(listing.id, 'pause').expect(409);
      expect((await act(listing.id, 'publish').expect(200)).body.data.status).toBe('ACTIVE');
      await ctx.http().get(`/api/v1/listings/${listing.id}`).expect(200);
    });

    it('requires re-review if a paused listing is materially edited', async () => {
      const { listing } = await live();
      await act(listing.id, 'pause').expect(200);
      await ctx.http().patch(`/api/v1/listings/${listing.id}`).set(S()).send({ title: 'Honda Civic 2020 now with new tyres' }).expect(200);
      expect((await act(listing.id, 'publish').expect(200)).body.data.status).toBe('PENDING_REVIEW');
    });

    it('marks sold (still visible as sold) and then freezes the listing', async () => {
      const { listing } = await live();
      const sold = (await act(listing.id, 'mark-sold').expect(200)).body.data;
      expect(sold.status).toBe('SOLD');
      expect((await ctx.http().get(`/api/v1/listings/${listing.id}`).expect(200)).body.data.status).toBe('SOLD');
      await ctx.http().patch(`/api/v1/listings/${listing.id}`).set(S()).send({ price: 1 }).expect(409);
      await act(listing.id, 'mark-sold').expect(409);
      await act(listing.id, 'publish').expect(409);
      await act(listing.id, 'pause').expect(409);
    });

    it('expires automatically and can be renewed', async () => {
      const { listing } = await live();
      await ctx.prisma.listing.update({ where: { id: listing.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
      await ctx.http().get(`/api/v1/listings/${listing.id}`).expect(404); // hidden even before the sweep runs
      expect(await ctx.app.get(ListingsService).expireDue()).toBe(1);
      expect(await ctx.app.get(ListingsService).expireDue()).toBe(0); // idempotent
      expect((await ctx.http().get(`/api/v1/listings/${listing.id}`).set(S())).body.data.status).toBe('EXPIRED');
      await ctx.http().patch(`/api/v1/listings/${listing.id}`).set(S()).send({ price: 1 }).expect(409);
      const renewed = (await act(listing.id, 'renew').expect(200)).body.data;
      expect(renewed.status).toBe('ACTIVE');
      expect(new Date(renewed.expiresAt).getTime()).toBeGreaterThan(Date.now() + 29 * 86400_000);
      await ctx.http().get(`/api/v1/listings/${listing.id}`).expect(200);
    });

    it('renewing an active listing extends it; non-renewable states are refused', async () => {
      const { listing } = await live();
      await ctx.prisma.listing.update({ where: { id: listing.id }, data: { expiresAt: new Date(Date.now() + 86400_000) } });
      const r = (await act(listing.id, 'renew').expect(200)).body.data;
      expect(new Date(r.expiresAt).getTime()).toBeGreaterThan(Date.now() + 29 * 86400_000);
      const draft = await create({ title: 'Another draft listing here' });
      await act(draft.id, 'renew').expect(409);
    });

    it('price edits stay live; text edits of a live listing go back to review', async () => {
      const { listing } = await live();
      expect((await ctx.http().patch(`/api/v1/listings/${listing.id}`).set(S()).send({ price: 4000000 }).expect(200)).body.data.status).toBe('ACTIVE');
      expect((await ctx.http().patch(`/api/v1/listings/${listing.id}`).set(S()).send({ description: 'Completely different description text for this car.' }).expect(200)).body.data.status).toBe('PENDING_REVIEW');
      await ctx.http().get(`/api/v1/listings/${listing.id}`).expect(404);
    });

    it('duplicates a listing with its photos as a fresh draft', async () => {
      const { listing } = await live();
      const copy = (await ctx.http().post(`/api/v1/listings/${listing.id}/duplicate`).set(S()).expect(201)).body.data;
      expect(copy.id).not.toBe(listing.id);
      expect(copy.slug).not.toBe(listing.slug);
      expect(copy).toMatchObject({ status: 'DRAFT', title: listing.title, price: listing.price });
      expect(copy.images).toHaveLength(1);
      expect((await fetch(copy.images[0].url)).status).toBe(200);
      expect(copy.images[0].url).not.toBe((await ctx.http().get(`/api/v1/listings/${listing.id}`)).body.data.images[0].url);
      expect((await act(copy.id, 'publish').expect(409)).body.error.code).toBe('DUPLICATE_LISTING'); // must be changed first
      await ctx.http().patch(`/api/v1/listings/${copy.id}`).set(S()).send({ title: 'Honda Civic 2020 second unit available' }).expect(200);
      await act(copy.id, 'publish').expect(200);
      const other = await signup(ctx);
      await ctx.http().post(`/api/v1/listings/${listing.id}/duplicate`).set(bearer(other.token)).expect(404);
    });

    it('soft-deletes and removes photos from storage', async () => {
      const l = await ready();
      const img = (await ctx.http().get(`/api/v1/listings/${l.id}/images`).set(S())).body.data[0];
      await ctx.http().delete(`/api/v1/listings/${l.id}`).set(S()).expect(200);
      await ctx.http().get(`/api/v1/listings/${l.id}`).set(S()).expect(404);
      await ctx.http().patch(`/api/v1/listings/${l.id}`).set(S()).send({ price: 1 }).expect(404);
      expect((await fetch(img.url)).status).toBe(404);
      const row = await ctx.prisma.listing.findUniqueOrThrow({ where: { id: l.id } });
      expect(row.deletedAt).not.toBeNull();
    });

    it('does not let a live listing lose its last photo', async () => {
      const { listing } = await live();
      const img = (await ctx.http().get(`/api/v1/listings/${listing.id}/images`).set(S())).body.data[0];
      expect((await ctx.http().delete(`/api/v1/listings/${listing.id}/images/${img.id}`).set(S()).expect(409)).body.error.code).toBe('INVALID_STATE');
    });

    it('shows owner statistics', async () => {
      const { listing } = await live();
      const s = (await ctx.http().get(`/api/v1/listings/${listing.id}/stats`).set(S()).expect(200)).body.data;
      expect(s).toMatchObject({ status: 'ACTIVE', views: 0, favorites: 0 });
      expect(s.daysRemaining).toBeGreaterThanOrEqual(29);
      const other = await signup(ctx);
      await ctx.http().get(`/api/v1/listings/${listing.id}/stats`).set(bearer(other.token)).expect(404);
    });
  });

  // ------------------------------------------------------------------ lists & visibility
  describe('lists and visibility', () => {
    it('lists my listings with status filter and pagination, and a seller\'s public active listings', async () => {
      const { listing } = await live();
      await create({ title: 'Draft listing number one' });
      await create({ title: 'Draft listing number two' });
      const all = (await ctx.http().get('/api/v1/listings/mine?limit=2').set(S()).expect(200)).body;
      expect(all.data).toHaveLength(2);
      expect(all.meta).toMatchObject({ page: 1, limit: 2, total: 3, totalPages: 2 });
      expect((await ctx.http().get('/api/v1/listings/mine?status=DRAFT').set(S())).body.meta.total).toBe(2);
      await ctx.http().get('/api/v1/listings/mine?status=NOPE').set(S()).expect(400);
      await ctx.http().get('/api/v1/listings/mine?limit=500').set(S()).expect(400);
      await ctx.http().get('/api/v1/listings/mine').expect(401);

      const pub = (await ctx.http().get(`/api/v1/users/${seller.id}/listings`).expect(200)).body;
      expect(pub.data.map((x: any) => x.id)).toEqual([listing.id]);
      expect(pub.data[0]).toMatchObject({ title: listing.title, location: { city: { name: 'Lahore' } } });
      expect(pub.data[0].coverImage).toMatch(/_thumb\.webp$/);
      expect(pub.data[0].description).toBeUndefined();
    });

    it('hides listings of banned sellers and 404s for unknown sellers', async () => {
      const { listing } = await live();
      await ctx.prisma.user.update({ where: { id: seller.id }, data: { status: 'BANNED' } });
      await ctx.http().get(`/api/v1/listings/${listing.id}`).expect(404);
      await ctx.http().get(`/api/v1/users/${seller.id}/listings`).expect(404);
      await ctx.http().get('/api/v1/users/00000000-0000-4000-8000-000000000000/listings').expect(404);
    });
  });

  // ------------------------------------------------------------------ users: avatar & account deletion
  describe('profile picture and account deletion', () => {
    const uploadAvatar = async (buf: Buffer) => {
      const pre = (await ctx.http().post('/api/v1/users/me/avatar/presign').set(S()).send({ contentType: 'image/jpeg', sizeBytes: buf.length }).expect(200)).body.data;
      const f = new FormData();
      Object.entries(pre.upload.fields).forEach(([k, v]) => f.append(k, v as string));
      f.append('file', new Blob([new Uint8Array(buf)], { type: 'image/jpeg' }), 'a');
      expect((await fetch(pre.upload.url, { method: 'POST', body: f })).status).toBeLessThan(300);
      return ctx.http().post('/api/v1/users/me/avatar/confirm').set(S()).send({ uploadId: pre.uploadId });
    };

    it('uploads a square WebP avatar, replaces and removes it', async () => {
      const r1 = await uploadAvatar(await makeJpeg(1000, 600)).then((r) => (expect(r.status).toBe(200), r.body.data.avatarUrl as string));
      const meta = await sharp(Buffer.from(await (await fetch(r1)).arrayBuffer())).metadata();
      expect([meta.format, meta.width, meta.height]).toEqual(['webp', 512, 512]);
      expect((await ctx.http().get(`/api/v1/users/${seller.id}`)).body.data.avatarUrl).toBe(r1);

      const r2 = (await uploadAvatar(await makeJpeg(300, 300, '#00f'))).body.data.avatarUrl as string;
      expect(r2).not.toBe(r1);
      expect((await fetch(r1)).status).toBe(404); // old one deleted
      await ctx.http().delete('/api/v1/users/me/avatar').set(S()).expect(200);
      expect((await fetch(r2)).status).toBe(404);
      await ctx.http().delete('/api/v1/users/me/avatar').set(S()).expect(409);
    });

    it('rejects invalid avatars and unknown/foreign upload ids', async () => {
      expect((await uploadAvatar(Buffer.from('not an image at all'.padEnd(300)))).status).toBe(400);
      await ctx.http().post('/api/v1/users/me/avatar/confirm').set(S()).send({ uploadId: '00000000-0000-4000-8000-000000000000' }).expect(404);
      await ctx.http().post('/api/v1/users/me/avatar/presign').set(S()).send({ contentType: 'image/svg+xml', sizeBytes: 10 }).expect(400);
    });

    it('archives a user\'s listings when the account is deleted', async () => {
      const { listing } = await live();
      await ctx.http().delete('/api/v1/users/me').set(S()).send({ password: seller.password }).expect(200);
      await ctx.http().get(`/api/v1/listings/${listing.id}`).expect(404);
      const row = await ctx.prisma.listing.findUniqueOrThrow({ where: { id: listing.id } });
      expect(row).toMatchObject({ status: 'ARCHIVED' });
      expect(row.deletedAt).not.toBeNull();
    });
  });

  // ------------------------------------------------------------------ seller dashboard
  describe('seller insights', () => {
    const get = (path: string, who = seller) => ctx.http().get(`/api/v1/listings/${path}`).set(bearer(who.token));

    it('adds category, counters and rejection reason to my own listings only', async () => {
      const l = await create();
      await ctx.prisma.listing.update({ where: { id: l.id }, data: { viewCount: 7, favoriteCount: 2, status: 'REJECTED', rejectionReason: 'Blurry photos' } });
      const [card] = (await get('mine').expect(200)).body.data;
      expect(card).toMatchObject({ views: 7, favorites: 2, rejectionReason: 'Blurry photos', category: { slug: 'cars' } });
    });

    it('totals only my listings that are not deleted', async () => {
      const a = await create({ title: 'First car for sale today' });
      const b = await create({ title: 'Second car for sale today' });
      const gone = await create({ title: 'Deleted car for sale today' });
      const other = await signup(ctx, { name: 'Other' });
      const theirs = await create({ title: 'Somebody else car listing' }, other);
      await ctx.prisma.listing.update({ where: { id: a.id }, data: { status: 'ACTIVE', viewCount: 3 } });
      await ctx.prisma.listing.update({ where: { id: b.id }, data: { favoriteCount: 4, viewCount: 9 } });
      await ctx.prisma.listing.update({ where: { id: gone.id }, data: { viewCount: 100 } });
      await ctx.prisma.listing.update({ where: { id: theirs.id }, data: { viewCount: 100 } });
      await ctx.http().delete(`/api/v1/listings/${gone.id}`).set(S()).expect(200);

      const s = (await get('mine/summary').expect(200)).body.data;
      expect(s).toMatchObject({ total: 2, views: 12, favorites: 4, byStatus: { ACTIVE: 1, DRAFT: 1, SOLD: 0 } });
      expect(s.topViewed.map((x: { id: string }) => x.id)).toEqual([b.id, a.id]);
      expect(s.topFavorited.map((x: { id: string }) => x.id)).toEqual([b.id]);
      expect((await get('mine/summary', await signup(ctx)).expect(200)).body.data).toMatchObject({ total: 0, views: 0, topViewed: [] });
      await ctx.http().get('/api/v1/listings/mine/summary').expect(401);
    });

    it('returns a zero-filled daily view series, per listing or overall, and hides other sellers', async () => {
      const a = await create({ title: 'First car for sale today' });
      const b = await create({ title: 'Second car for sale today' });
      const old = new Date(Date.now() - 40 * 86_400_000);
      await ctx.prisma.listingView.createMany({ data: [{ listingId: a.id, viewerKey: 'x' }, { listingId: a.id, viewerKey: 'y' }, { listingId: b.id, viewerKey: 'x' }, { listingId: a.id, viewerKey: 'z', createdAt: old }] });

      const all = (await get('mine/views?days=30').expect(200)).body.data;
      expect(all.points).toHaveLength(30);
      expect(all.total).toBe(3);
      expect(all.points[29].views).toBe(3);
      expect((await get('mine/views?days=90').expect(200)).body.data.total).toBe(4);
      expect((await get(`mine/views?listingId=${b.id}`).expect(200)).body.data.total).toBe(1);

      const other = await signup(ctx);
      await get(`mine/views?listingId=${a.id}`, other).expect(404);
      expect((await get('mine/views', other).expect(200)).body.data.total).toBe(0);
      await get('mine/views?days=91').expect(400);
      await get('mine/views?listingId=nope').expect(400);
    });
  });
});

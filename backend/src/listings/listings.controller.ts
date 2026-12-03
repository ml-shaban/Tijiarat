import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { AuthUser, Client, ClientMeta, CurrentUser } from '../common/decorators/current-user.decorator';
import { OptionalAuth, Public } from '../common/decorators/public.decorator';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { PaginationDto } from '../common/utils/pagination.dto';
import { AdminListingsQueryDto, CreateListingDto, FeatureListingDto, MarkSoldDto, MyListingsQueryDto, PresignImageDto, ReasonDto, ReorderImagesDto, SellerViewsQueryDto, UpdateListingDto } from './dto/listing.dto';
import { SearchQueryDto } from '../search/dto/search.dto';
import { SearchService } from '../search/search.service';
import { ListingImagesService } from './listing-images.service';
import { ListingViewsService } from './listing-views.service';
import { ListingsService } from './listings.service';
import { SellerInsightsService } from './seller-insights.service';

const uuid = () => new ParseUUIDPipe();

@ApiTags('Listings')
@ApiBearerAuth()
@Controller('listings')
export class ListingsController {
  constructor(
    private readonly listings: ListingsService,
    private readonly images: ListingImagesService,
    private readonly search: SearchService,
    private readonly views: ListingViewsService,
    private readonly insights: SellerInsightsService,
  ) {}

  @OptionalAuth() @Get() @ApiOperation({ summary: 'Browse active listings (same filters, sorting and pagination as /search)' })
  browse(@Query() q: SearchQueryDto, @CurrentUser() u?: AuthUser) { return this.search.search(q, u?.id); }

  @Post() @ApiOperation({ summary: 'Create a draft listing' }) @ResponseMessage('Listing created')
  create(@CurrentUser() u: AuthUser, @Body() dto: CreateListingDto) { return this.listings.create(u.id, dto); }

  @Get('mine') @ApiOperation({ summary: 'My listings (all statuses)' })
  mine(@CurrentUser() u: AuthUser, @Query() q: MyListingsQueryDto) { return this.listings.mine(u.id, q); }

  @Get('mine/summary') @ApiOperation({ summary: 'Totals across my listings, plus the most viewed and most saved' })
  summary(@CurrentUser() u: AuthUser) { return this.insights.summary(u.id); }

  @Get('mine/views') @ApiOperation({ summary: 'Views of my listings per day (Pakistan time)' })
  dailyViews(@CurrentUser() u: AuthUser, @Query() q: SellerViewsQueryDto) { return this.insights.views(u.id, q.days, q.listingId); }

  @OptionalAuth() @Get(':idOrSlug') @ApiOperation({ summary: 'Listing details by id or slug (public for active/sold; owners and staff see all)' })
  async get(@Param('idOrSlug') idOrSlug: string, @Client() c: ClientMeta, @CurrentUser() u?: AuthUser) {
    const listing = await this.listings.getOne(idOrSlug, { id: u?.id, role: u?.role });
    // Not awaited: counting a view must never slow down or fail the response.
    void this.views.record({ id: listing.id, sellerId: listing.seller.id, status: listing.status }, { userId: u?.id, ip: c.ip, userAgent: c.userAgent });
    return listing;
  }

  @Get(':id/preview') @ApiOperation({ summary: 'Owner preview of a listing in any status' })
  preview(@Param('id', uuid()) id: string, @CurrentUser() u: AuthUser) { return this.listings.preview(id, u.id); }

  @Get(':id/stats') @ApiOperation({ summary: 'Listing statistics (owner)' })
  stats(@Param('id', uuid()) id: string, @CurrentUser() u: AuthUser) { return this.listings.stats(id, u.id); }

  @Patch(':id') @ApiOperation({ summary: 'Edit a listing (owner)' }) @ResponseMessage('Listing updated')
  update(@Param('id', uuid()) id: string, @CurrentUser() u: AuthUser, @Body() dto: UpdateListingDto) { return this.listings.update(id, u.id, dto); }

  @Delete(':id') @ApiOperation({ summary: 'Delete a listing (soft delete)' }) @ResponseMessage('Listing deleted')
  remove(@Param('id', uuid()) id: string, @CurrentUser() u: AuthUser) { return this.listings.remove(id, u.id); }

  @Post(':id/publish') @HttpCode(200) @ApiOperation({ summary: 'Publish (or resume) a listing; goes to review when moderation is enabled' }) @ResponseMessage('Listing submitted')
  publish(@Param('id', uuid()) id: string, @CurrentUser() u: AuthUser) { return this.listings.publish(id, u.id); }

  @Post(':id/pause') @HttpCode(200) @ApiOperation({ summary: 'Pause a listing (status ARCHIVED); publish again to resume' }) @ResponseMessage('Listing paused')
  pause(@Param('id', uuid()) id: string, @CurrentUser() u: AuthUser) { return this.listings.pause(id, u.id); }

  @Post(':id/mark-sold') @HttpCode(200) @ApiOperation({ summary: 'Mark as sold; optionally name the buyer (a user who chatted about the listing) so their review is verified' }) @ResponseMessage('Listing marked as sold')
  markSold(@Param('id', uuid()) id: string, @CurrentUser() u: AuthUser, @Body() dto: MarkSoldDto) { return this.listings.markSold(id, u.id, dto.buyerId); }

  @Post(':id/renew') @HttpCode(200) @ApiOperation({ summary: 'Renew an active or expired listing' }) @ResponseMessage('Listing renewed')
  renew(@Param('id', uuid()) id: string, @CurrentUser() u: AuthUser) { return this.listings.renew(id, u.id); }

  @Post(':id/duplicate') @ApiOperation({ summary: 'Create a draft copy of a listing (with photos)' }) @ResponseMessage('Listing duplicated')
  duplicate(@Param('id', uuid()) id: string, @CurrentUser() u: AuthUser) { return this.listings.duplicate(id, u.id); }

  // ---- images ----

  @Get(':id/images') @ApiOperation({ summary: 'Photos of my listing' })
  listImages(@Param('id', uuid()) id: string, @CurrentUser() u: AuthUser) { return this.images.list(id, u.id); }

  @Post(':id/images/presign') @HttpCode(200)
  @ApiOperation({ summary: 'Step 1: get a presigned POST to upload a photo directly to storage' })
  presign(@Param('id', uuid()) id: string, @CurrentUser() u: AuthUser, @Body() dto: PresignImageDto) { return this.images.presign(id, u.id, dto); }

  @Put(':id/images/order') @ApiOperation({ summary: 'Reorder photos (send all ids)' })
  reorder(@Param('id', uuid()) id: string, @CurrentUser() u: AuthUser, @Body() dto: ReorderImagesDto) { return this.images.reorder(id, u.id, dto.imageIds); }

  @Post(':id/images/:imageId/confirm') @HttpCode(200)
  @ApiOperation({ summary: 'Step 2: confirm the upload; the server validates, compresses, converts to WebP, makes a thumbnail' })
  confirm(@Param('id', uuid()) id: string, @Param('imageId', uuid()) imageId: string, @CurrentUser() u: AuthUser) { return this.images.confirm(id, imageId, u.id); }

  @Post(':id/images/:imageId/cover') @HttpCode(200) @ApiOperation({ summary: 'Set the cover photo' })
  cover(@Param('id', uuid()) id: string, @Param('imageId', uuid()) imageId: string, @CurrentUser() u: AuthUser) { return this.images.setCover(id, imageId, u.id); }

  @Delete(':id/images/:imageId') @ApiOperation({ summary: 'Delete a photo' }) @ResponseMessage('Image deleted')
  removeImage(@Param('id', uuid()) id: string, @Param('imageId', uuid()) imageId: string, @CurrentUser() u: AuthUser) { return this.images.remove(id, imageId, u.id); }
}

@ApiTags('Users')
@Controller('users')
export class UserListingsController {
  constructor(private readonly listings: ListingsService) {}

  @Public() @Get(':id/listings') @ApiOperation({ summary: "A seller's active listings" })
  list(@Param('id', uuid()) id: string, @Query() q: PaginationDto) { return this.listings.publicBySeller(id, q); }
}

@ApiTags('Admin / Listings')
@ApiBearerAuth()
@Roles(Role.MODERATOR)
@Controller('admin/listings')
export class AdminListingsController {
  constructor(private readonly listings: ListingsService) {}

  @Get() @ApiOperation({ summary: 'All listings (oldest first; filter by status, seller, text). Use status=PENDING_REVIEW for the queue.' })
  list(@Query() q: AdminListingsQueryDto) { return this.listings.adminList(q); }

  @Get(':id') @ApiOperation({ summary: 'Listing details (staff view)' })
  get(@Param('id', uuid()) id: string, @CurrentUser() u: AuthUser) { return this.listings.adminGet(id, { id: u.id, role: u.role }); }

  @Post(':id/approve') @HttpCode(200) @ApiOperation({ summary: 'Approve a pending listing' }) @ResponseMessage('Listing approved')
  approve(@Param('id', uuid()) id: string, @CurrentUser() u: AuthUser, @Client() c: ClientMeta) { return this.listings.approve(id, u, c.ip); }

  @Post(':id/reject') @HttpCode(200) @ApiOperation({ summary: 'Reject a pending listing with a reason' }) @ResponseMessage('Listing rejected')
  reject(@Param('id', uuid()) id: string, @Body() dto: ReasonDto, @CurrentUser() u: AuthUser, @Client() c: ClientMeta) { return this.listings.reject(id, dto.reason, u, c.ip); }

  @Post(':id/remove') @HttpCode(200) @ApiOperation({ summary: 'Remove a listing from the marketplace' }) @ResponseMessage('Listing removed')
  remove(@Param('id', uuid()) id: string, @Body() dto: ReasonDto, @CurrentUser() u: AuthUser, @Client() c: ClientMeta) { return this.listings.adminRemove(id, dto.reason, u, c.ip); }

  @Roles(Role.ADMIN) @Post(':id/feature') @HttpCode(200) @ApiOperation({ summary: 'Feature an active listing for N days' }) @ResponseMessage('Listing featured')
  feature(@Param('id', uuid()) id: string, @Body() dto: FeatureListingDto, @CurrentUser() u: AuthUser, @Client() c: ClientMeta) { return this.listings.feature(id, dto.days, u, c.ip); }

  @Roles(Role.ADMIN) @Delete(':id/feature') @ApiOperation({ summary: 'Remove featured status' }) @ResponseMessage('Listing unfeatured')
  unfeature(@Param('id', uuid()) id: string, @CurrentUser() u: AuthUser, @Client() c: ClientMeta) { return this.listings.feature(id, null, u, c.ip); }
}

import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { IsEnum, IsOptional } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { AuthUser, Client, ClientMeta, CurrentUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { CreateReviewDto, ListReviewsDto, ReplyDto, UpdateReviewDto } from './dto/review.dto';
import { ReviewsService } from './reviews.service';
import { ReasonDto } from '../listings/dto/listing.dto';

const uuid = () => new ParseUUIDPipe();

class AdminReviewsQueryDto extends ListReviewsDto {
  @ApiPropertyOptional({ enum: ['VISIBLE', 'HIDDEN'] }) @IsOptional() @IsEnum({ VISIBLE: 'VISIBLE', HIDDEN: 'HIDDEN' }) status?: 'VISIBLE' | 'HIDDEN';
}

@ApiTags('Reviews')
@ApiBearerAuth()
@Controller('reviews')
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Post() @ApiOperation({ summary: 'Review the seller of a listing (verified if the seller marked it sold to you; otherwise you must have chatted)' }) @ResponseMessage('Review posted')
  create(@CurrentUser() u: AuthUser, @Body() dto: CreateReviewDto) { return this.reviews.create(u.id, dto); }

  @Get('mine') @ApiOperation({ summary: 'Reviews I wrote (including hidden ones)' })
  mine(@CurrentUser() u: AuthUser, @Query() q: ListReviewsDto) { return this.reviews.written(u.id, q); }

  @Patch(':id') @ApiOperation({ summary: 'Edit my review' }) @ResponseMessage('Review updated')
  update(@CurrentUser() u: AuthUser, @Param('id', uuid()) id: string, @Body() dto: UpdateReviewDto) { return this.reviews.update(u.id, id, dto); }

  @Delete(':id') @ApiOperation({ summary: 'Delete my review' }) @ResponseMessage('Review deleted')
  async remove(@CurrentUser() u: AuthUser, @Param('id', uuid()) id: string) { await this.reviews.remove(u.id, id); return null; }

  @Put(':id/reply') @ApiOperation({ summary: 'Seller: publicly answer a review about me' }) @ResponseMessage('Reply saved')
  reply(@CurrentUser() u: AuthUser, @Param('id', uuid()) id: string, @Body() dto: ReplyDto) { return this.reviews.reply(u.id, id, dto.reply); }

  @Delete(':id/reply') @ApiOperation({ summary: 'Seller: remove my reply' }) @ResponseMessage('Reply removed')
  async removeReply(@CurrentUser() u: AuthUser, @Param('id', uuid()) id: string) { await this.reviews.removeReply(u.id, id); return null; }
}

@ApiTags('Reviews')
@Controller('users')
export class UserReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Public() @Get(':id/reviews') @ApiOperation({ summary: "A seller's visible reviews, newest first" })
  list(@Param('id', uuid()) id: string, @Query() q: ListReviewsDto) { return this.reviews.forUser(id, q); }

  @Public() @Get(':id/rating') @ApiOperation({ summary: 'Average rating, counts (all / verified) and 1-5 distribution' })
  rating(@Param('id', uuid()) id: string) { return this.reviews.summary(id); }
}

@ApiTags('Admin / Reviews')
@ApiBearerAuth()
@Roles(Role.MODERATOR)
@Controller('admin/reviews')
export class AdminReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get() @ApiQuery({ name: 'status', required: false, enum: ['VISIBLE', 'HIDDEN'] }) @ApiOperation({ summary: 'All reviews, newest first' })
  list(@Query() q: AdminReviewsQueryDto) { return this.reviews.adminList(q); }

  @Post(':id/hide') @HttpCode(200) @ApiOperation({ summary: 'Hide a review (removes it from the public list and rating)' }) @ResponseMessage('Review hidden')
  hide(@Param('id', uuid()) id: string, @Body() dto: ReasonDto, @CurrentUser() u: AuthUser, @Client() c: ClientMeta) { return this.reviews.hide(u, id, dto.reason, { ip: c.ip }); }

  @Post(':id/unhide') @HttpCode(200) @ApiOperation({ summary: 'Show a hidden review again' }) @ResponseMessage('Review restored')
  unhide(@Param('id', uuid()) id: string, @CurrentUser() u: AuthUser, @Client() c: ClientMeta) { return this.reviews.unhide(u, id, c.ip); }
}

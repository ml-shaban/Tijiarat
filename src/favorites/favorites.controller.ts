import { BadRequestException, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { isUUID } from 'class-validator';
import { ErrorCode } from '../common/constants/error-codes';
import { AuthUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { PaginationDto } from '../common/utils/pagination.dto';
import { FavoritesService } from './favorites.service';

@ApiTags('Favorites')
@ApiBearerAuth()
@Controller('favorites')
export class FavoritesController {
  constructor(private readonly favorites: FavoritesService) {}

  @Get() @ApiOperation({ summary: 'My favorite listings (newest first)' })
  list(@CurrentUser() u: AuthUser, @Query() q: PaginationDto) { return this.favorites.list(u.id, q); }

  @Get('check') @ApiOperation({ summary: 'Which of these listings are favorited by me? (up to 50 ids)' })
  @ApiQuery({ name: 'ids', description: 'Comma-separated listing ids' })
  check(@CurrentUser() u: AuthUser, @Query('ids') ids = '') {
    const list = [...new Set(String(ids).split(',').map((s) => s.trim()).filter(Boolean))];
    if (!list.length || list.length > 50 || !list.every((i) => isUUID(i))) {
      throw new BadRequestException({ message: 'ids must be 1-50 comma-separated listing ids', code: ErrorCode.VALIDATION_ERROR });
    }
    return this.favorites.check(u.id, list);
  }

  @Post(':listingId') @HttpCode(200) @ApiOperation({ summary: 'Add to favorites (idempotent)' }) @ResponseMessage('Added to favorites')
  add(@CurrentUser() u: AuthUser, @Param('listingId', new ParseUUIDPipe()) id: string) { return this.favorites.add(u.id, id); }

  @Delete(':listingId') @ApiOperation({ summary: 'Remove from favorites (idempotent)' }) @ResponseMessage('Removed from favorites')
  remove(@CurrentUser() u: AuthUser, @Param('listingId', new ParseUUIDPipe()) id: string) { return this.favorites.remove(u.id, id); }
}

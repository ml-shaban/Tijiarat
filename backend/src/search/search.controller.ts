import { Controller, Delete, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { OptionalAuth, Public } from '../common/decorators/public.decorator';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { LimitQueryDto, SearchQueryDto, SuggestQueryDto } from './dto/search.dto';
import { SearchHistoryService } from './search-history.service';
import { SearchService } from './search.service';

@ApiTags('Search')
@Controller('search')
export class SearchController {
  constructor(private readonly search: SearchService, private readonly history: SearchHistoryService) {}

  @OptionalAuth() @Get() @ApiOperation({ summary: 'Search active listings (text, filters, sorting, pagination)' })
  run(@Query() q: SearchQueryDto, @CurrentUser() u?: AuthUser) { return this.search.search(q, u?.id); }

  @Public() @Get('suggestions') @ApiOperation({ summary: 'Autocomplete: popular past searches, then matching listing titles' })
  suggestions(@Query() q: SuggestQueryDto) { return this.search.suggestions(q.q); }

  @Public() @Get('trending') @ApiOperation({ summary: 'Trending searches of the last 7 days' })
  trending(@Query() q: LimitQueryDto) { return this.history.trending(q.limit); }

  @ApiBearerAuth() @Get('history') @ApiOperation({ summary: 'My recent searches' })
  mine(@CurrentUser() u: AuthUser, @Query() q: LimitQueryDto) { return this.history.mine(u.id, q.limit); }

  @ApiBearerAuth() @Delete('history') @ApiOperation({ summary: 'Clear my search history' }) @ResponseMessage('Search history cleared')
  clear(@CurrentUser() u: AuthUser) { return this.history.clearMine(u.id); }
}

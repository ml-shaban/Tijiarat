import { Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { PaginationDto } from '../common/utils/pagination.dto';
import { BlocksService } from './blocks.service';

const uuid = () => new ParseUUIDPipe();

@ApiTags('Blocks')
@ApiBearerAuth()
@Controller('users')
export class BlocksController {
  constructor(private readonly blocks: BlocksService) {}

  @Get('me/blocks') @ApiOperation({ summary: 'Users I have blocked' })
  list(@CurrentUser() u: AuthUser, @Query() q: PaginationDto) { return this.blocks.list(u.id, q); }

  @Post(':id/block') @HttpCode(200) @ApiOperation({ summary: 'Block a user: neither of you can start or continue a chat with the other' }) @ResponseMessage('User blocked')
  block(@CurrentUser() u: AuthUser, @Param('id', uuid()) id: string) { return this.blocks.block(u.id, id); }

  @Delete(':id/block') @ApiOperation({ summary: 'Unblock a user' }) @ResponseMessage('User unblocked')
  unblock(@CurrentUser() u: AuthUser, @Param('id', uuid()) id: string) { return this.blocks.unblock(u.id, id); }
}

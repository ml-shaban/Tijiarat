import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { AuthUser, Client, ClientMeta, CurrentUser } from '../common/decorators/current-user.decorator';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { ActionsQueryDto, CreateNoteDto, NotesQueryDto, SuspendUserDto, WarnUserDto } from './dto/moderation.dto';
import { ModerationService } from './moderation.service';

const uuid = () => new ParseUUIDPipe();

@ApiTags('Admin / Moderation')
@ApiBearerAuth()
@Roles(Role.MODERATOR)
@Controller('admin')
export class ModerationController {
  constructor(private readonly moderation: ModerationService) {}

  @Post('users/:id/warn') @HttpCode(200) @ApiOperation({ summary: 'Warn a user (they are notified)' }) @ResponseMessage('User warned')
  warn(@Param('id', uuid()) id: string, @Body() dto: WarnUserDto, @CurrentUser() u: AuthUser, @Client() c: ClientMeta) { return this.moderation.warn(u, id, dto.reason, { ip: c.ip }); }

  @Post('users/:id/suspend') @HttpCode(200) @ApiOperation({ summary: 'Suspend a user (cannot publish, renew, chat or review); optionally for N days' }) @ResponseMessage('User suspended')
  suspend(@Param('id', uuid()) id: string, @Body() dto: SuspendUserDto, @CurrentUser() u: AuthUser, @Client() c: ClientMeta) { return this.moderation.suspend(u, id, dto.reason, dto.days, { ip: c.ip }); }

  @Roles(Role.ADMIN) @Post('users/:id/ban') @HttpCode(200) @ApiOperation({ summary: 'Ban a user and sign them out everywhere' }) @ResponseMessage('User banned')
  ban(@Param('id', uuid()) id: string, @Body() dto: WarnUserDto, @CurrentUser() u: AuthUser, @Client() c: ClientMeta) { return this.moderation.ban(u, id, dto.reason, { ip: c.ip }); }

  @Roles(Role.ADMIN) @Post('users/:id/restore') @HttpCode(200) @ApiOperation({ summary: 'Lift a suspension or ban' }) @ResponseMessage('User restored')
  restore(@Param('id', uuid()) id: string, @Body() dto: WarnUserDto, @CurrentUser() u: AuthUser, @Client() c: ClientMeta) { return this.moderation.restore(u, id, dto.reason, { ip: c.ip }); }

  @Get('users/:id/moderation-history') @ApiOperation({ summary: 'A user\'s actions, report counts and staff notes' })
  history(@Param('id', uuid()) id: string) { return this.moderation.history(id); }

  @Get('moderation/actions') @ApiOperation({ summary: 'Recent moderation actions across the platform' })
  actions(@Query() q: ActionsQueryDto) { return this.moderation.actions(q); }

  @Post('notes') @ApiOperation({ summary: 'Add an internal staff note to a user, listing or report' }) @ResponseMessage('Note added')
  addNote(@Body() dto: CreateNoteDto, @CurrentUser() u: AuthUser, @Client() c: ClientMeta) { return this.moderation.addNote(u, dto.targetType, dto.targetId, dto.body, c.ip); }

  @Get('notes') @ApiOperation({ summary: 'Staff notes of a user, listing or report' })
  notes(@Query() q: NotesQueryDto) { return this.moderation.notes(q.targetType, q.targetId); }
}

import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { DevicesService } from './devices.service';
import { ListNotificationsDto, RegisterDeviceDto, UnregisterDeviceDto, UpdatePreferencesDto } from './dto/notification.dto';
import { NotificationsService } from './notifications.service';
import { PreferencesService } from './preferences.service';

const uuid = () => new ParseUUIDPipe();

@ApiTags('Notifications')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService, private readonly prefs: PreferencesService) {}

  @Get() @ApiOperation({ summary: 'My notifications (newest first)' })
  list(@CurrentUser() u: AuthUser, @Query() q: ListNotificationsDto) { return this.notifications.list(u.id, q, q.unread === true); }

  @Get('unread-count') @ApiOperation({ summary: 'Number of unread notifications' })
  unread(@CurrentUser() u: AuthUser) { return this.notifications.unreadCount(u.id); }

  @Get('preferences') @ApiOperation({ summary: 'My notification preferences' })
  getPrefs(@CurrentUser() u: AuthUser) { return this.prefs.get(u.id); }

  @Put('preferences') @ApiOperation({ summary: 'Update channels and muted types' }) @ResponseMessage('Preferences updated')
  setPrefs(@CurrentUser() u: AuthUser, @Body() dto: UpdatePreferencesDto) { return this.prefs.update(u.id, dto); }

  @Post('read-all') @HttpCode(200) @ApiOperation({ summary: 'Mark everything as read' })
  readAll(@CurrentUser() u: AuthUser) { return this.notifications.markAllRead(u.id); }

  @Post(':id/read') @HttpCode(200) @ApiOperation({ summary: 'Mark one notification as read' })
  read(@CurrentUser() u: AuthUser, @Param('id', uuid()) id: string) { return this.notifications.markRead(u.id, id); }

  @Delete(':id') @ApiOperation({ summary: 'Delete a notification' }) @ResponseMessage('Notification deleted')
  remove(@CurrentUser() u: AuthUser, @Param('id', uuid()) id: string) { return this.notifications.remove(u.id, id); }
}

@ApiTags('Notifications')
@ApiBearerAuth()
@Controller('devices')
export class DevicesController {
  constructor(private readonly devices: DevicesService) {}

  @Get() @ApiOperation({ summary: 'My registered push devices' })
  list(@CurrentUser() u: AuthUser) { return this.devices.list(u.id); }

  @Post() @HttpCode(200) @ApiOperation({ summary: 'Register (or refresh) a push token; call after login and whenever the token changes' }) @ResponseMessage('Device registered')
  register(@CurrentUser() u: AuthUser, @Body() dto: RegisterDeviceDto) { return this.devices.register(u.id, dto); }

  @Post('unregister') @HttpCode(200) @ApiOperation({ summary: 'Remove a push token; call on logout' })
  unregister(@CurrentUser() u: AuthUser, @Body() dto: UnregisterDeviceDto) { return this.devices.unregister(u.id, dto.token); }
}

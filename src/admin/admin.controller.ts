import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { AuthUser, Client, ClientMeta, CurrentUser } from '../common/decorators/current-user.decorator';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { AdminSettingsService } from './admin-settings.service';
import { AdminUsersService } from './admin-users.service';
import { AnalyticsService } from './analytics.service';
import { AdminUsersQueryDto, ChangeRoleDto, SettingValueDto, TimeseriesQueryDto, TopQueryDto } from './dto/admin.dto';

const uuid = () => new ParseUUIDPipe();

@ApiTags('Admin')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('admin')
export class AdminController {
  @Get('ping')
  @ApiOperation({ summary: 'Admin-only connectivity/RBAC check' })
  ping() {
    return { ok: true };
  }
}

@ApiTags('Admin / Users')
@ApiBearerAuth()
@Roles(Role.MODERATOR)
@Controller('admin/users')
export class AdminUsersController {
  constructor(private readonly users: AdminUsersService) {}

  @Get() @ApiOperation({ summary: 'Search and filter users (name / email / phone, role, status, phone verified)' })
  list(@Query() q: AdminUsersQueryDto) { return this.users.list(q); }

  @Get(':id') @ApiOperation({ summary: 'User detail with activity statistics (warn / suspend / ban / restore live under the moderation endpoints)' })
  get(@Param('id', uuid()) id: string) { return this.users.get(id); }

  @Roles(Role.SUPER_ADMIN) @Patch(':id/role') @ApiOperation({ summary: 'Change a user\'s role (super admin only, never your own)' }) @ResponseMessage('Role updated')
  role(@Param('id', uuid()) id: string, @Body() dto: ChangeRoleDto, @CurrentUser() u: AuthUser, @Client() c: ClientMeta) { return this.users.changeRole(u, id, dto.role, dto.reason, c.ip); }

  @Roles(Role.ADMIN) @Post(':id/force-logout') @HttpCode(200) @ApiOperation({ summary: 'Sign a user out of every device' }) @ResponseMessage('User signed out')
  logout(@Param('id', uuid()) id: string, @CurrentUser() u: AuthUser, @Client() c: ClientMeta) { return this.users.forceLogout(u, id, c.ip); }
}

@ApiTags('Admin / Settings')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('admin/settings')
export class AdminSettingsController {
  constructor(private readonly settings: AdminSettingsService) {}

  @Get() @ApiOperation({ summary: 'All platform settings with defaults, current values and allowed ranges' })
  list() { return this.settings.list(); }

  @Get(':key') @ApiOperation({ summary: 'One setting' })
  get(@Param('key') key: string) { return this.settings.get(key); }

  @Put(':key') @ApiOperation({ summary: 'Override a setting (applies within ~30 s on every instance)' }) @ResponseMessage('Setting updated')
  update(@Param('key') key: string, @Body() dto: SettingValueDto, @CurrentUser() u: AuthUser, @Client() c: ClientMeta) { return this.settings.update(u.id, key, dto.value, c.ip); }

  @Delete(':key') @ApiOperation({ summary: 'Remove the override and return to the default' }) @ResponseMessage('Setting reset')
  reset(@Param('key') key: string, @CurrentUser() u: AuthUser, @Client() c: ClientMeta) { return this.settings.reset(u.id, key, c.ip); }
}

@ApiTags('Admin / Analytics')
@ApiBearerAuth()
@Controller('admin')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Roles(Role.MODERATOR) @Get('dashboard') @ApiOperation({ summary: 'Headline numbers: users, listings, moderation queue, engagement' })
  dashboard() { return this.analytics.overview(); }

  @Roles(Role.ADMIN) @Get('analytics/timeseries') @ApiOperation({ summary: 'Daily or weekly counts of a metric (zero-filled)' })
  timeseries(@Query() q: TimeseriesQueryDto) { return this.analytics.timeseries(q); }

  @Roles(Role.ADMIN) @Get('analytics/top-categories') @ApiOperation({ summary: 'Categories with the most new listings' })
  categories(@Query() q: TopQueryDto) { return this.analytics.topCategories(q); }

  @Roles(Role.ADMIN) @Get('analytics/top-cities') @ApiOperation({ summary: 'Cities with the most new listings' })
  cities(@Query() q: TopQueryDto) { return this.analytics.topCities(q); }

  @Roles(Role.ADMIN) @Get('analytics/top-searches') @ApiOperation({ summary: 'Most frequent searches (zeroResults=true shows unmet demand)' })
  searches(@Query() q: TopQueryDto) { return this.analytics.topSearches(q); }

  @Roles(Role.ADMIN) @Get('analytics/staff-activity') @ApiOperation({ summary: 'Audited actions per staff member' })
  staff(@Query() q: TopQueryDto) { return this.analytics.staffActivity(q); }
}

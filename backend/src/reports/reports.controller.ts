import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { AuthUser, Client, ClientMeta, CurrentUser } from '../common/decorators/current-user.decorator';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { PaginationDto } from '../common/utils/pagination.dto';
import { AdminReportsQueryDto, CreateReportDto, ResolveReportDto } from './dto/report.dto';
import { ReportsService } from './reports.service';

const uuid = () => new ParseUUIDPipe();

@ApiTags('Reports')
@ApiBearerAuth()
@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Post() @ApiOperation({ summary: 'Report a listing, user, conversation or review' }) @ResponseMessage('Report received')
  create(@CurrentUser() u: AuthUser, @Body() dto: CreateReportDto) { return this.reports.create(u.id, dto); }

  @Get('mine') @ApiOperation({ summary: 'Reports I sent and their status' })
  mine(@CurrentUser() u: AuthUser, @Query() q: PaginationDto) { return this.reports.myReports(u.id, q); }
}

@ApiTags('Admin / Reports')
@ApiBearerAuth()
@Roles(Role.MODERATOR)
@Controller('admin/reports')
export class AdminReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get() @ApiOperation({ summary: 'Report queue (open ones oldest first)' })
  list(@Query() q: AdminReportsQueryDto) { return this.reports.adminList(q); }

  @Get('stats') @ApiOperation({ summary: 'Counts by status and open reports by target type' })
  stats() { return this.reports.stats(); }

  @Get(':id') @ApiOperation({ summary: 'One report with evidence snapshot, actions taken and staff notes' })
  get(@Param('id', uuid()) id: string) { return this.reports.adminGet(id); }

  @Post(':id/assign') @HttpCode(200) @ApiOperation({ summary: 'Claim a report (status IN_REVIEW)' }) @ResponseMessage('Report assigned')
  assign(@Param('id', uuid()) id: string, @CurrentUser() u: AuthUser, @Client() c: ClientMeta) { return this.reports.assign(id, u, c.ip); }

  @Post(':id/resolve') @HttpCode(200) @ApiOperation({ summary: 'Close a report, optionally removing the listing / hiding the review / warning, suspending or banning the user' }) @ResponseMessage('Report closed')
  resolve(@Param('id', uuid()) id: string, @Body() dto: ResolveReportDto, @CurrentUser() u: AuthUser, @Client() c: ClientMeta) { return this.reports.resolve(id, u, dto, c.ip); }
}

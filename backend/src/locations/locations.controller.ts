import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { AuthUser, Client, ClientMeta, CurrentUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { CreateLocationDto, ListLocationsDto, SearchLocationsDto, UpdateLocationDto } from './dto/location.dto';
import { LocationsService } from './locations.service';

@ApiTags('Locations')
@Public()
@Controller('locations')
export class LocationsController {
  constructor(private readonly locations: LocationsService) {}

  @Get() @ApiOperation({ summary: 'Provinces (default) or children of parentId (cities, areas)' })
  list(@Query() q: ListLocationsDto) { return this.locations.children(q.parentId); }

  @Get('search') @ApiOperation({ summary: 'Search cities and areas by name' })
  search(@Query() q: SearchLocationsDto) { return this.locations.search(q.q); }

  @Get(':id') @ApiOperation({ summary: 'Location with its path (province > city > area)' })
  get(@Param('id', new ParseUUIDPipe()) id: string) { return this.locations.getWithPath(id); }
}

@ApiTags('Admin / Locations')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('admin/locations')
export class AdminLocationsController {
  constructor(private readonly locations: LocationsService) {}

  @Post() @ApiOperation({ summary: 'Add a province/city/area under a parent' }) @ResponseMessage('Location created')
  create(@Body() dto: CreateLocationDto, @CurrentUser() u: AuthUser, @Client() c: ClientMeta) { return this.locations.create(dto, u.id, c.ip); }

  @Patch(':id') @ApiOperation({ summary: 'Edit or disable a location' })
  update(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: UpdateLocationDto, @CurrentUser() u: AuthUser, @Client() c: ClientMeta) { return this.locations.update(id, dto, u.id, c.ip); }
}

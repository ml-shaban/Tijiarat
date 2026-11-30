import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';

/** Placeholder; the full admin API arrives in Phase 7. Already enforces role-based access. */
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

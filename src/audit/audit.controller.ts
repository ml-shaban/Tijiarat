import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsDate, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { Roles } from '../common/decorators/roles.decorator';
import { PaginationDto } from '../common/utils/pagination.dto';
import { AuditService } from './audit.service';

export class AuditQueryDto extends PaginationDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() actorId?: string;
  @ApiPropertyOptional({ description: 'Exact action ("report.resolved") or a prefix ending in ".*" ("moderation.*")' }) @IsOptional() @IsString() @MaxLength(60) action?: string;
  @ApiPropertyOptional({ example: 'Listing' }) @IsOptional() @IsString() @MaxLength(40) targetType?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(60) targetId?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() from?: Date;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() to?: Date;
}

@ApiTags('Admin / Audit')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('admin/audit-logs')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get() @ApiOperation({ summary: 'Audit trail of staff actions, newest first' })
  list(@Query() q: AuditQueryDto) { return this.audit.search(q); }
}

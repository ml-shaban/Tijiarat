import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ReportReason, ReportStatus, ReportTargetType } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsUUID, Length, Max, Min } from 'class-validator';
import { PaginationDto } from '../../common/utils/pagination.dto';
import { sanitizeBlock } from '../../common/utils/transforms';

export class CreateReportDto {
  @ApiProperty({ enum: ReportTargetType }) @IsEnum(ReportTargetType) targetType: ReportTargetType;
  @ApiProperty({ description: 'Listing, user, conversation or review id' }) @IsUUID() targetId: string;
  @ApiProperty({ enum: ReportReason }) @IsEnum(ReportReason) reason: ReportReason;
  @ApiPropertyOptional({ maxLength: 1000 }) @IsOptional() @Length(1, 1000) @Transform(sanitizeBlock) details?: string;
}

export class AdminReportsQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: ReportStatus }) @IsOptional() @IsEnum(ReportStatus) status?: ReportStatus;
  @ApiPropertyOptional({ enum: ReportTargetType }) @IsOptional() @IsEnum(ReportTargetType) targetType?: ReportTargetType;
  @ApiPropertyOptional({ enum: ReportReason }) @IsOptional() @IsEnum(ReportReason) reason?: ReportReason;
  @ApiPropertyOptional({ description: 'Reports about this user' }) @IsOptional() @IsUUID() targetUserId?: string;
  @ApiPropertyOptional({ description: 'Assigned to this staff member' }) @IsOptional() @IsUUID() assigneeId?: string;
}

export const RESOLVE_ACTIONS = ['NO_ACTION', 'REMOVE_LISTING', 'HIDE_REVIEW', 'WARN_USER', 'SUSPEND_USER', 'BAN_USER'] as const;
export type ResolveAction = (typeof RESOLVE_ACTIONS)[number];

export class ResolveReportDto {
  @ApiProperty({ enum: RESOLVE_ACTIONS, description: 'NO_ACTION closes the report as DISMISSED; every other action closes it as RESOLVED' })
  @IsEnum(RESOLVE_ACTIONS) action: ResolveAction;
  @ApiProperty({ description: 'Staff-visible outcome; also sent to the offender as the reason when an action is taken' }) @Length(5, 500) @Transform(sanitizeBlock) resolution: string;
  @ApiPropertyOptional({ description: 'SUSPEND_USER only; omit for open-ended', minimum: 1, maximum: 365 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(365) suspendDays?: number;
}

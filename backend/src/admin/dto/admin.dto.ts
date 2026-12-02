import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AccountStatus, Role } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsDefined, IsEnum, IsIn, IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { PaginationDto } from '../../common/utils/pagination.dto';
import { trim } from '../../common/utils/transforms';

const bool = ({ value }: { value: unknown }) => (value === 'true' || value === true ? true : value === 'false' || value === false ? false : value);

export class AdminUsersQueryDto extends PaginationDto {
  @ApiPropertyOptional({ description: 'Matches name, email or phone (contains, case-insensitive)' }) @IsOptional() @IsString() @Length(1, 100) @Transform(trim) q?: string;
  @ApiPropertyOptional({ enum: Role }) @IsOptional() @IsEnum(Role) role?: Role;
  @ApiPropertyOptional({ enum: AccountStatus }) @IsOptional() @IsEnum(AccountStatus) status?: AccountStatus;
  @ApiPropertyOptional({ description: 'true = phone verified, false = not verified' }) @IsOptional() @Transform(bool) @IsBoolean() phoneVerified?: boolean;
  @ApiPropertyOptional({ enum: ['createdAt', 'lastActiveAt', 'fullName'], default: 'createdAt' }) @IsOptional() @IsIn(['createdAt', 'lastActiveAt', 'fullName']) sort: 'createdAt' | 'lastActiveAt' | 'fullName' = 'createdAt';
  @ApiPropertyOptional({ enum: ['asc', 'desc'], default: 'desc' }) @IsOptional() @IsIn(['asc', 'desc']) order: 'asc' | 'desc' = 'desc';
}

export class ChangeRoleDto {
  @ApiProperty({ enum: Role }) @IsEnum(Role) role: Role;
  @ApiProperty() @Length(5, 500) @Transform(trim) reason: string;
}

export class SettingValueDto {
  @ApiProperty({ description: 'Number or boolean, matching the setting type' }) @IsDefined() value: unknown;
}

export const METRICS = ['users', 'listings', 'conversations', 'messages', 'reports', 'reviews', 'views', 'searches'] as const;
export type Metric = (typeof METRICS)[number];

export class TimeseriesQueryDto {
  @ApiProperty({ enum: METRICS }) @IsIn(METRICS) metric: Metric;
  @ApiPropertyOptional({ default: 30, minimum: 1, maximum: 365 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(365) days: number = 30;
  @ApiPropertyOptional({ enum: ['day', 'week'], default: 'day' }) @IsOptional() @IsIn(['day', 'week']) interval: 'day' | 'week' = 'day';
}

export class TopQueryDto {
  @ApiPropertyOptional({ default: 30, minimum: 1, maximum: 365 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(365) days: number = 30;
  @ApiPropertyOptional({ default: 10, minimum: 1, maximum: 50 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit: number = 10;
  @ApiPropertyOptional({ description: 'top-searches only: true = only searches that found nothing' }) @IsOptional() @Transform(bool) @IsBoolean() zeroResults?: boolean;
}

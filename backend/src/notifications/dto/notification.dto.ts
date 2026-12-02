import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { DevicePlatform, NotificationType } from '@prisma/client';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsEnum, IsIn, IsOptional, IsString, Length, MaxLength } from 'class-validator';
import { PaginationDto } from '../../common/utils/pagination.dto';
import { sanitizeLine, trim } from '../../common/utils/transforms';
import { MUTABLE_TYPES } from '../notification-types';

const bool = ({ value }: { value: unknown }) => (value === 'true' || value === true ? true : value === 'false' || value === false ? false : value);

export class ListNotificationsDto extends PaginationDto {
  @ApiPropertyOptional({ description: 'Only unread notifications' }) @IsOptional() @Transform(bool) @IsBoolean() unread?: boolean;
}

export class RegisterDeviceDto {
  @ApiProperty({ description: 'FCM / APNs / web-push token' }) @IsString() @Length(16, 4096) @Transform(trim) token: string;
  @ApiProperty({ enum: DevicePlatform }) @IsEnum(DevicePlatform) platform: DevicePlatform;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) @Transform(sanitizeLine) deviceName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(30) @Transform(sanitizeLine) appVersion?: string;
}

export class UnregisterDeviceDto {
  @ApiProperty() @IsString() @Length(16, 4096) @Transform(trim) token: string;
}

export class UpdatePreferencesDto {
  @ApiPropertyOptional() @IsOptional() @IsBoolean() push?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() email?: boolean;
  @ApiPropertyOptional({ enum: NotificationType, isArray: true, description: 'Types to silence completely (only mutable types are accepted)' })
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsIn(MUTABLE_TYPES, { each: true }) mutedTypes?: NotificationType[];
}

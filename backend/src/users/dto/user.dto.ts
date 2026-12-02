import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsString, IsUUID, Length, Matches, MaxLength, ValidateIf } from 'class-validator';
import { sanitizeBlock, sanitizeLine } from '../../common/utils/transforms';

export class UpdateProfileDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(2, 100) @Transform(sanitizeLine) fullName?: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsString() @MaxLength(500) @Transform(sanitizeBlock) bio?: string | null;
  @ApiPropertyOptional({ nullable: true, description: 'City or area id; null clears it' })
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsUUID() locationId?: string | null;
}

export class ChangePasswordDto {
  @ApiPropertyOptional({ description: 'Required when the account already has a password' })
  @IsOptional() @IsString() @Length(1, 128) currentPassword?: string;
  @ApiProperty() @IsString() @Length(8, 128) @Matches(/(?=.*[A-Za-z])(?=.*\d)/, { message: 'password must contain at least one letter and one number' })
  newPassword: string;
}

export class DeleteAccountDto {
  @ApiPropertyOptional({ description: 'Required when the account has a password' })
  @IsOptional() @IsString() @Length(1, 128) password?: string;
}

export class NotificationPrefsDto {
  @ApiPropertyOptional() @IsOptional() @IsBoolean() push?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() email?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() sms?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() messages?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() listingUpdates?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() marketing?: boolean;
}

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';
import { PK_E164_REGEX } from '../../common/utils/phone.util';
import { sanitizeLine, toE164, toEmail, trim } from '../../common/utils/transforms';

const PHONE_MSG = 'phone must be a valid Pakistani mobile number (e.g. 03001234567 or +923001234567)';
const PASSWORD_MSG = 'password must be 8-128 characters and contain at least one letter and one number';

export class DeviceDto {
  @ApiPropertyOptional({ example: 'Pixel 8 / Android app' })
  @IsOptional() @IsString() @MaxLength(100) @Transform(trim)
  deviceName?: string;
}

export class RegisterDto extends DeviceDto {
  @ApiProperty({ example: 'Ali Khan' })
  @IsString() @Length(2, 100) @Transform(sanitizeLine)
  fullName: string;

  @ApiPropertyOptional({ example: 'ali@example.com', description: 'Provide email and/or phone' })
  @IsOptional() @IsEmail() @MaxLength(254) @Transform(toEmail)
  email?: string;

  @ApiPropertyOptional({ example: '03001234567', description: 'Normalized to +92XXXXXXXXXX' })
  @IsOptional() @Matches(PK_E164_REGEX, { message: PHONE_MSG }) @Transform(toE164)
  phone?: string;

  @ApiProperty({ example: 'Secret123' })
  @IsString() @Length(8, 128) @Matches(/(?=.*[A-Za-z])(?=.*\d)/, { message: PASSWORD_MSG })
  password: string;
}

export class LoginDto extends DeviceDto {
  @ApiProperty({ example: 'ali@example.com', description: 'Email address or Pakistani phone number' })
  @IsString() @Length(3, 254) @Transform(trim)
  identifier: string;

  @ApiProperty()
  @IsString() @Length(1, 128)
  password: string;
}

export class SendOtpDto {
  @ApiProperty({ example: '03001234567' })
  @Matches(PK_E164_REGEX, { message: PHONE_MSG }) @Transform(toE164)
  phone: string;
}

export class VerifyOtpDto extends DeviceDto {
  @ApiProperty({ example: '03001234567' })
  @Matches(PK_E164_REGEX, { message: PHONE_MSG }) @Transform(toE164)
  phone: string;

  @ApiProperty({ example: '123456' })
  @Matches(/^\d{4,8}$/, { message: 'otp must be 4-8 digits' })
  otp: string;
}

export class ConfirmPhoneDto {
  @ApiProperty({ example: '123456' })
  @Matches(/^\d{4,8}$/, { message: 'otp must be 4-8 digits' })
  otp: string;
}

export class RefreshDto {
  @ApiProperty()
  @IsString() @Length(40, 200)
  refreshToken: string;
}

import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { ListingCondition, ListingStatus } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsEnum, IsIn, IsInt, IsNumber, IsObject, IsOptional,
  IsString, IsUUID, Length, Max, MaxLength, Min, ValidateIf,
} from 'class-validator';
import { PaginationDto } from '../../common/utils/pagination.dto';
import { sanitizeBlock, sanitizeLine, trim } from '../../common/utils/transforms';
import { ALLOWED_IMAGE_TYPES } from '../../uploads/image.service';

export const CURRENCIES = ['PKR', 'USD', 'AED', 'SAR'] as const;

export class CreateListingDto {
  @ApiProperty({ example: 'iPhone 13 128GB PTA approved' }) @IsString() @Length(5, 100) @Transform(sanitizeLine) title: string;
  @ApiProperty() @IsString() @Length(20, 5000) @Transform(sanitizeBlock) description: string;
  @ApiProperty({ description: 'Leaf category (subcategory) id' }) @IsUUID() categoryId: string;
  @ApiProperty({ example: 185000 }) @IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false }) @Min(0) @Max(9_999_999_999) price: number;
  @ApiPropertyOptional({ enum: CURRENCIES, default: 'PKR' }) @IsOptional() @IsIn(CURRENCIES) currency?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() negotiable?: boolean;
  @ApiPropertyOptional({ enum: ListingCondition, nullable: true }) @IsOptional() @ValidateIf((_, v) => v !== null) @IsEnum(ListingCondition) condition?: ListingCondition | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() @Length(1, 60) @Transform(sanitizeLine) brand?: string | null;
  @ApiPropertyOptional({ description: 'Values for the category attributes (see GET /categories/:id/attributes)' }) @IsOptional() @IsObject() attributes?: Record<string, unknown>;
  @ApiProperty({ description: 'City or area id' }) @IsUUID() locationId: string;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(-90) @Max(90) latitude?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(-180) @Max(180) longitude?: number;
  @ApiPropertyOptional({ description: 'Show my phone number to signed-in buyers' }) @IsOptional() @IsBoolean() showPhone?: boolean;
  @ApiPropertyOptional({ default: true }) @IsOptional() @IsBoolean() allowChat?: boolean;
}

export class UpdateListingDto extends PartialType(CreateListingDto) {}

export class MyListingsQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: ListingStatus }) @IsOptional() @IsEnum(ListingStatus) status?: ListingStatus;
}

export class SellerViewsQueryDto {
  @ApiPropertyOptional({ default: 30, minimum: 1, maximum: 90, description: 'View rows are kept for 90 days by default' }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(90) days: number = 30;
  @ApiPropertyOptional({ description: 'Limit to one of my listings' }) @IsOptional() @IsUUID() listingId?: string;
}

export class PresignImageDto {
  @ApiProperty({ enum: ALLOWED_IMAGE_TYPES }) @IsIn(ALLOWED_IMAGE_TYPES) contentType: string;
  @ApiProperty({ description: 'File size in bytes' }) @IsInt() @Min(1) sizeBytes: number;
}

export class ReorderImagesDto {
  @ApiProperty({ type: [String], description: 'ALL ready image ids in the desired order' })
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(30) @ArrayUnique() @IsUUID(undefined, { each: true }) imageIds: string[];
}

export class ReasonDto {
  @ApiProperty() @IsString() @Length(5, 500) @Transform(trim) reason: string;
}

export class FeatureListingDto {
  @ApiProperty({ minimum: 1, maximum: 90 }) @IsInt() @Min(1) @Max(90) days: number;
}

export class AdminListingsQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: ListingStatus }) @IsOptional() @IsEnum(ListingStatus) status?: ListingStatus;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) @Transform(trim) q?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() sellerId?: string;
}

export class MarkSoldDto {
  @ApiPropertyOptional({ description: 'The buyer, if they were a Tijiarat user who messaged you about this listing' }) @IsOptional() @IsUUID() buyerId?: string;
}

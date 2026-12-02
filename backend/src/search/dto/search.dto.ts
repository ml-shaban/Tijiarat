import { ApiPropertyOptional } from '@nestjs/swagger';
import { ListingCondition } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsEnum, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { PaginationDto } from '../../common/utils/pagination.dto';
import { sanitizeLine, trim } from '../../common/utils/transforms';
import { SearchSort } from '../search.provider';

export const SEARCH_SORTS: SearchSort[] = ['relevance', 'recent', 'price_asc', 'price_desc', 'popular'];
const bool = ({ value }: { value: unknown }) => (value === 'true' || value === true ? true : value === 'false' || value === false ? false : value);

export class SearchQueryDto extends PaginationDto {
  @ApiPropertyOptional({ description: 'Free text: title, brand, description, category, city' }) @IsOptional() @IsString() @MaxLength(100) @Transform(sanitizeLine) q?: string;
  @ApiPropertyOptional({ description: 'Category id or slug (includes subcategories)' }) @IsOptional() @IsString() @MaxLength(100) @Transform(trim) category?: string;
  @ApiPropertyOptional({ description: 'Subcategory id or slug; takes precedence over `category`' }) @IsOptional() @IsString() @MaxLength(100) @Transform(trim) subcategory?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber({ allowNaN: false, allowInfinity: false }) @Min(0) @Max(9_999_999_999) minPrice?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber({ allowNaN: false, allowInfinity: false }) @Min(0) @Max(9_999_999_999) maxPrice?: number;
  @ApiPropertyOptional({ enum: ListingCondition }) @IsOptional() @IsEnum(ListingCondition) condition?: ListingCondition;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(60) @Transform(sanitizeLine) brand?: string;
  @ApiPropertyOptional({ description: 'Province id' }) @IsOptional() @IsUUID() province?: string;
  @ApiPropertyOptional({ description: 'City id' }) @IsOptional() @IsUUID() city?: string;
  @ApiPropertyOptional({ description: 'Area id' }) @IsOptional() @IsUUID() area?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(bool) @IsBoolean() negotiable?: boolean;
  @ApiPropertyOptional({ description: 'true = only currently featured listings, false = only the others' }) @IsOptional() @Transform(bool) @IsBoolean() featured?: boolean;
  @ApiPropertyOptional({ description: 'Only listings published in the last N days', minimum: 1, maximum: 365 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(365) postedWithinDays?: number;
  @ApiPropertyOptional({ enum: SEARCH_SORTS, description: 'Default: relevance when `q` is given, otherwise recent' }) @IsOptional() @IsIn(SEARCH_SORTS) sort?: SearchSort;
}

export class SuggestQueryDto {
  @ApiPropertyOptional({ description: 'Prefix typed so far (min 2 characters)' }) @IsString() @MaxLength(60) @Transform(sanitizeLine) q: string;
}

export class LimitQueryDto {
  @ApiPropertyOptional({ default: 10, maximum: 20 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(20) limit: number = 10;
}

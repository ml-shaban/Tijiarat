import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AttributeType } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsEnum, IsInt, IsNumber, IsOptional, IsString, IsUUID,
  Length, Matches, Max, MaxLength, Min, ValidateNested,
} from 'class-validator';
import { trim } from '../../common/utils/transforms';

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export class CreateCategoryDto {
  @ApiProperty() @IsString() @Length(2, 80) @Transform(trim) name: string;
  @ApiPropertyOptional({ description: 'Generated from name when omitted' })
  @IsOptional() @Matches(SLUG) @MaxLength(80) slug?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) @Transform(trim) description?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) icon?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) image?: string;
  @ApiPropertyOptional({ description: 'Omit for a top-level category' }) @IsOptional() @IsUUID() parentId?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(100000) sortOrder?: number;
  @ApiPropertyOptional({ default: true }) @IsOptional() @IsBoolean() isActive?: boolean;
}

export class UpdateCategoryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(2, 80) @Transform(trim) name?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(SLUG) @MaxLength(80) slug?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) @Transform(trim) description?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) icon?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) image?: string;
  @ApiPropertyOptional({ description: 'Move under another category; null to make top-level' })
  @IsOptional() @IsUUID() parentId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(100000) sortOrder?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}

class ReorderItem {
  @ApiProperty() @IsUUID() id: string;
  @ApiProperty() @IsInt() @Min(0) @Max(100000) sortOrder: number;
}
export class ReorderCategoriesDto {
  @ApiProperty({ type: [ReorderItem] })
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => ReorderItem)
  items: ReorderItem[];
}

export class CreateAttributeDto {
  @ApiProperty({ example: 'engine_capacity' }) @Matches(/^[a-z][a-z0-9_]{0,39}$/, { message: 'key must be snake_case (a-z, 0-9, _), max 40 chars' }) key: string;
  @ApiProperty({ example: 'Engine capacity' }) @IsString() @Length(1, 80) @Transform(trim) label: string;
  @ApiProperty({ enum: AttributeType }) @IsEnum(AttributeType) type: AttributeType;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() required?: boolean;
  @ApiPropertyOptional({ type: [String], description: 'Required for SELECT' })
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @IsString({ each: true }) @Length(1, 80, { each: true }) options?: string[];
  @ApiPropertyOptional() @IsOptional() @IsNumber() min?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() max?: number;
  @ApiPropertyOptional({ example: 'cc' }) @IsOptional() @IsString() @MaxLength(20) unit?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(100000) sortOrder?: number;
}

export class UpdateAttributeDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 80) @Transform(trim) label?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() required?: boolean;
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @IsString({ each: true }) @Length(1, 80, { each: true }) options?: string[];
  @ApiPropertyOptional() @IsOptional() @IsNumber() min?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() max?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(20) unit?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(100000) sortOrder?: number;
}

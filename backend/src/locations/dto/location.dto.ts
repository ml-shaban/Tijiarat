import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsNumber, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min, MinLength } from 'class-validator';
import { trim } from '../../common/utils/transforms';

export class CreateLocationDto {
  @ApiProperty({ description: 'Parent location. Child type is derived: Province under Country, City under Province, Area under City.' })
  @IsUUID() parentId: string;
  @ApiProperty({ example: 'Johar Town' }) @IsString() @Length(2, 100) @Transform(trim) name: string;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(-90) @Max(90) latitude?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(-180) @Max(180) longitude?: number;
}

export class UpdateLocationDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(2, 100) @Transform(trim) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(-90) @Max(90) latitude?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(-180) @Max(180) longitude?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}

export class ListLocationsDto {
  @ApiPropertyOptional({ description: 'Parent id. Omit to list Pakistan\'s provinces.' })
  @IsOptional() @IsUUID() parentId?: string;
}

export class SearchLocationsDto {
  @ApiProperty({ minLength: 2 }) @IsString() @MinLength(2) @MaxLength(60) @Transform(trim) q: string;
}

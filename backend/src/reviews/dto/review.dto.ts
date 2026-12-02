import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsUUID, Length, Max, Min } from 'class-validator';
import { PaginationDto } from '../../common/utils/pagination.dto';
import { sanitizeBlock } from '../../common/utils/transforms';

const bool = ({ value }: { value: unknown }) => (value === 'true' || value === true ? true : value === 'false' || value === false ? false : value);

export class CreateReviewDto {
  @ApiProperty({ description: 'The listing you bought or enquired about; the seller of that listing is reviewed' }) @IsUUID() listingId: string;
  @ApiProperty({ minimum: 1, maximum: 5 }) @IsInt() @Min(1) @Max(5) rating: number;
  @ApiPropertyOptional({ maxLength: 1000 }) @IsOptional() @Length(1, 1000) @Transform(sanitizeBlock) comment?: string;
}

export class UpdateReviewDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 5 }) @IsOptional() @IsInt() @Min(1) @Max(5) rating?: number;
  @ApiPropertyOptional({ maxLength: 1000 }) @IsOptional() @Length(1, 1000) @Transform(sanitizeBlock) comment?: string;
}

export class ReplyDto {
  @ApiProperty({ maxLength: 1000 }) @Length(1, 1000) @Transform(sanitizeBlock) reply: string;
}

export class ListReviewsDto extends PaginationDto {
  @ApiPropertyOptional({ description: 'true = only verified purchases' }) @IsOptional() @Transform(bool) @IsBoolean() verified?: boolean;
}

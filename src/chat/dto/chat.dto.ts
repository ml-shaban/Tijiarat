import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min } from 'class-validator';
import { PaginationDto } from '../../common/utils/pagination.dto';
import { sanitizeBlock } from '../../common/utils/transforms';

const bool = ({ value }: { value: unknown }) => (value === 'true' || value === true ? true : value === 'false' || value === false ? false : value);

export class SendMessageDto {
  @ApiProperty({ minLength: 1, maxLength: 2000 }) @IsString() @Length(1, 2000) @Transform(sanitizeBlock) body: string;
  @ApiPropertyOptional({ description: 'Client-generated id (e.g. a UUID). Re-sending the same id never creates a duplicate.' })
  @IsOptional() @IsString() @Length(8, 64) @Matches(/^[A-Za-z0-9_-]+$/) clientMessageId?: string;
}

export class StartConversationDto extends SendMessageDto {
  @ApiProperty() @IsUUID() listingId: string;
}

export class ListConversationsDto extends PaginationDto {
  @ApiPropertyOptional({ enum: ['all', 'buying', 'selling'], default: 'all' }) @IsOptional() @IsIn(['all', 'buying', 'selling']) role: 'all' | 'buying' | 'selling' = 'all';
  @ApiPropertyOptional({ description: 'true = archived conversations only', default: false }) @IsOptional() @Transform(bool) @IsBoolean() archived?: boolean;
}

export class ListMessagesDto {
  @ApiPropertyOptional({ default: 30, maximum: 100 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit: number = 30;
  @ApiPropertyOptional({ description: '`meta.nextCursor` of the previous page: returns older messages' }) @IsOptional() @IsString() @MaxLength(200) before?: string;
}

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ModerationActionType, NoteTargetType } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsUUID, Length, Max, Min } from 'class-validator';
import { PaginationDto } from '../../common/utils/pagination.dto';
import { sanitizeBlock, sanitizeLine } from '../../common/utils/transforms';

export class WarnUserDto {
  @ApiProperty({ description: 'Shown to the user' }) @Length(5, 500) @Transform(sanitizeLine) reason: string;
}

export class SuspendUserDto extends WarnUserDto {
  @ApiPropertyOptional({ description: 'Omit for an open-ended suspension', minimum: 1, maximum: 365 })
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(365) days?: number;
}

export class CreateNoteDto {
  @ApiProperty({ enum: NoteTargetType }) @IsEnum(NoteTargetType) targetType: NoteTargetType;
  @ApiProperty() @IsUUID() targetId: string;
  @ApiProperty() @Length(1, 2000) @Transform(sanitizeBlock) body: string;
}

export class NotesQueryDto extends PaginationDto {
  @ApiProperty({ enum: NoteTargetType }) @IsEnum(NoteTargetType) targetType: NoteTargetType;
  @ApiProperty() @IsUUID() targetId: string;
}

export class ActionsQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: ModerationActionType }) @IsOptional() @IsEnum(ModerationActionType) type?: ModerationActionType;
  @ApiPropertyOptional() @IsOptional() @IsUUID() targetUserId?: string;
}

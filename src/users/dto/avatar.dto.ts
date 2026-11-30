import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsInt, IsUUID, Min } from 'class-validator';
import { ALLOWED_IMAGE_TYPES } from '../../uploads/image.service';

export class PresignAvatarDto {
  @ApiProperty({ enum: ALLOWED_IMAGE_TYPES }) @IsIn(ALLOWED_IMAGE_TYPES) contentType: string;
  @ApiProperty() @IsInt() @Min(1) sizeBytes: number;
}
export class ConfirmAvatarDto {
  @ApiProperty() @IsUUID() uploadId: string;
}

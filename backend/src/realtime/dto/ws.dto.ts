import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsString, IsUUID, Length, Matches } from 'class-validator';
import { sanitizeBlock } from '../../common/utils/transforms';

export class WsSendMessageDto {
  @IsUUID() conversationId: string;
  @IsString() @Length(1, 2000) @Transform(sanitizeBlock) body: string;
  @IsOptional() @IsString() @Length(8, 64) @Matches(/^[A-Za-z0-9_-]+$/) clientMessageId?: string;
}

export class WsConversationDto {
  @IsUUID() conversationId: string;
}

export class WsTypingDto {
  @IsUUID() conversationId: string;
  @IsBoolean() isTyping: boolean;
}

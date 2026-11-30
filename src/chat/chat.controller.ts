import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { ChatService } from './chat.service';
import { ListConversationsDto, ListMessagesDto, SendMessageDto, StartConversationDto } from './dto/chat.dto';

const uuid = () => new ParseUUIDPipe();

@ApiTags('Chat')
@ApiBearerAuth()
@Controller('conversations')
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Post() @ApiOperation({ summary: 'Message a seller about a listing (creates the conversation or reuses the existing one)' })
  start(@CurrentUser() u: AuthUser, @Body() dto: StartConversationDto) { return this.chat.start(u.id, dto); }

  @Get() @ApiOperation({ summary: 'My conversations, most recent first' })
  list(@CurrentUser() u: AuthUser, @Query() q: ListConversationsDto) { return this.chat.list(u.id, q); }

  @Get('unread-count') @ApiOperation({ summary: 'Unread messages and conversations (archived excluded)' })
  unread(@CurrentUser() u: AuthUser) { return this.chat.unreadTotal(u.id); }

  @Get(':id') @ApiOperation({ summary: 'One conversation' })
  get(@CurrentUser() u: AuthUser, @Param('id', uuid()) id: string) { return this.chat.get(u.id, id); }

  @Get(':id/messages') @ApiOperation({ summary: 'Messages, oldest to newest within a page; pass meta.nextCursor as `before` for older ones' })
  messages(@CurrentUser() u: AuthUser, @Param('id', uuid()) id: string, @Query() q: ListMessagesDto) { return this.chat.messages(u.id, id, q); }

  @Post(':id/messages') @ApiOperation({ summary: 'Send a message (idempotent with clientMessageId)' })
  async send(@CurrentUser() u: AuthUser, @Param('id', uuid()) id: string, @Body() dto: SendMessageDto) {
    return (await this.chat.send(u.id, id, dto.body, dto.clientMessageId)).message;
  }

  @Post(':id/read') @HttpCode(200) @ApiOperation({ summary: 'Mark the conversation as read' })
  read(@CurrentUser() u: AuthUser, @Param('id', uuid()) id: string) { return this.chat.markRead(u.id, id); }

  @Post(':id/archive') @HttpCode(200) @ApiOperation({ summary: 'Archive for me (a new incoming message brings it back)' })
  archive(@CurrentUser() u: AuthUser, @Param('id', uuid()) id: string) { return this.chat.setArchived(u.id, id, true); }

  @Delete(':id/archive') @ApiOperation({ summary: 'Unarchive' })
  unarchive(@CurrentUser() u: AuthUser, @Param('id', uuid()) id: string) { return this.chat.setArchived(u.id, id, false); }
}

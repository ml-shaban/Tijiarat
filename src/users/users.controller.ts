import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { ConfirmAvatarDto, PresignAvatarDto } from './dto/avatar.dto';
import { ChangePasswordDto, DeleteAccountDto, NotificationPrefsDto, UpdateProfileDto } from './dto/user.dto';
import { UsersService } from './users.service';

@ApiTags('Users')
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @ApiBearerAuth() @Get('me') @ApiOperation({ summary: 'My profile (private view)' })
  me(@CurrentUser() u: AuthUser) { return this.users.getMe(u.id); }

  @ApiBearerAuth() @Patch('me') @ApiOperation({ summary: 'Update my profile' }) @ResponseMessage('Profile updated')
  update(@CurrentUser() u: AuthUser, @Body() dto: UpdateProfileDto) { return this.users.updateMe(u.id, dto); }

  @ApiBearerAuth() @Post('me/change-password') @HttpCode(200) @ApiOperation({ summary: 'Change password; signs out other devices' }) @ResponseMessage('Password changed')
  changePassword(@CurrentUser() u: AuthUser, @Body() dto: ChangePasswordDto) { return this.users.changePassword(u.id, u.sessionId, dto); }

  @ApiBearerAuth() @Patch('me/notification-preferences') @ApiOperation({ summary: 'Update notification preferences' }) @ResponseMessage('Preferences updated')
  prefs(@CurrentUser() u: AuthUser, @Body() dto: NotificationPrefsDto) { return this.users.updateNotificationPrefs(u.id, dto); }

  @ApiBearerAuth() @Get('me/activity') @ApiOperation({ summary: 'Recent sign-in activity' })
  activity(@CurrentUser() u: AuthUser) { return this.users.activity(u.id); }

  @ApiBearerAuth() @Post('me/avatar/presign') @HttpCode(200) @ApiOperation({ summary: 'Step 1: presigned POST for a profile picture' })
  presignAvatar(@CurrentUser() u: AuthUser, @Body() dto: PresignAvatarDto) { return this.users.presignAvatar(u.id, dto); }

  @ApiBearerAuth() @Post('me/avatar/confirm') @HttpCode(200) @ApiOperation({ summary: 'Step 2: confirm upload; image is validated and converted to a 512px WebP' }) @ResponseMessage('Profile picture updated')
  confirmAvatar(@CurrentUser() u: AuthUser, @Body() dto: ConfirmAvatarDto) { return this.users.confirmAvatar(u.id, dto.uploadId); }

  @ApiBearerAuth() @Delete('me/avatar') @ApiOperation({ summary: 'Remove my profile picture' }) @ResponseMessage('Profile picture removed')
  removeAvatar(@CurrentUser() u: AuthUser) { return this.users.removeAvatar(u.id); }

  @ApiBearerAuth() @Delete('me') @ApiOperation({ summary: 'Delete my account (anonymizes data, signs out everywhere)' }) @ResponseMessage('Account deleted')
  remove(@CurrentUser() u: AuthUser, @Body() dto: DeleteAccountDto) { return this.users.deleteAccount(u.id, dto.password); }

  @Public() @Get(':id') @ApiOperation({ summary: 'Public seller profile' })
  publicProfile(@Param('id', new ParseUUIDPipe()) id: string) { return this.users.publicProfile(id); }
}

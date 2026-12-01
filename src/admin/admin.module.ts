import { Module } from '@nestjs/common';
import { AdminSettingsService } from './admin-settings.service';
import { AdminUsersService } from './admin-users.service';
import { AdminController, AdminSettingsController, AdminUsersController, AnalyticsController } from './admin.controller';
import { AnalyticsService } from './analytics.service';

@Module({
  controllers: [AdminController, AdminUsersController, AdminSettingsController, AnalyticsController],
  providers: [AdminUsersService, AdminSettingsService, AnalyticsService],
})
export class AdminModule {}

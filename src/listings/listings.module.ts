import { Module } from '@nestjs/common';
import { CategoriesModule } from '../categories/categories.module';
import { LocationsModule } from '../locations/locations.module';
import { ListingImagesService } from './listing-images.service';
import { ListingTasksService } from './listing-tasks.service';
import { AdminListingsController, ListingsController, UserListingsController } from './listings.controller';
import { ListingsService } from './listings.service';

@Module({
  imports: [CategoriesModule, LocationsModule],
  controllers: [ListingsController, UserListingsController, AdminListingsController],
  providers: [ListingsService, ListingImagesService, ListingTasksService],
  exports: [ListingsService, ListingImagesService],
})
export class ListingsModule {}

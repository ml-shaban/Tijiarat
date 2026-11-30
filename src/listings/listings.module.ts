import { Module } from '@nestjs/common';
import { CategoriesModule } from '../categories/categories.module';
import { LocationsModule } from '../locations/locations.module';
import { SearchModule } from '../search/search.module';
import { ListingViewsService } from './listing-views.service';
import { ListingImagesService } from './listing-images.service';
import { ListingTasksService } from './listing-tasks.service';
import { AdminListingsController, ListingsController, UserListingsController } from './listings.controller';
import { ListingsService } from './listings.service';

@Module({
  imports: [CategoriesModule, LocationsModule, SearchModule],
  controllers: [ListingsController, UserListingsController, AdminListingsController],
  providers: [ListingsService, ListingImagesService, ListingTasksService, ListingViewsService],
  exports: [ListingsService, ListingImagesService, ListingViewsService],
})
export class ListingsModule {}

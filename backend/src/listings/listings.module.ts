import { Module } from '@nestjs/common';
import { CategoriesModule } from '../categories/categories.module';
import { LocationsModule } from '../locations/locations.module';
import { SearchModule } from '../search/search.module';
import { ListingViewsService } from './listing-views.service';
import { ListingImagesService } from './listing-images.service';
import { AdminListingsController, ListingsController, UserListingsController } from './listings.controller';
import { ListingsService } from './listings.service';
import { SellerInsightsService } from './seller-insights.service';

@Module({
  imports: [CategoriesModule, LocationsModule, SearchModule],
  controllers: [ListingsController, UserListingsController, AdminListingsController],
  providers: [ListingsService, ListingImagesService, ListingViewsService, SellerInsightsService],
  exports: [ListingsService, ListingImagesService, ListingViewsService],
})
export class ListingsModule {}

import { Module } from '@nestjs/common';
import { LocationsModule } from '../locations/locations.module';
import { ReviewsModule } from '../reviews/reviews.module';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({ imports: [LocationsModule, ReviewsModule], controllers: [UsersController], providers: [UsersService], exports: [UsersService] })
export class UsersModule {}

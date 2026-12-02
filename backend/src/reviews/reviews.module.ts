import { Module } from '@nestjs/common';
import { BlocksModule } from '../blocks/blocks.module';
import { ModerationModule } from '../moderation/moderation.module';
import { AdminReviewsController, ReviewsController, UserReviewsController } from './reviews.controller';
import { ReviewsService } from './reviews.service';

@Module({
  imports: [BlocksModule, ModerationModule],
  controllers: [ReviewsController, UserReviewsController, AdminReviewsController],
  providers: [ReviewsService],
  exports: [ReviewsService],
})
export class ReviewsModule {}

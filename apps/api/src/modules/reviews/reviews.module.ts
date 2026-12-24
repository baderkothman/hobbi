import { Module } from '@nestjs/common';
import { CommunityModule } from '../community/community.module.js';
import { BookingReviewController, ClubReviewsController, MyReviewsController, ReviewReplyController } from './reviews.controller.js';
import { ReviewsPolicy } from './reviews.policy.js';
import { ReviewsService } from './reviews.service.js';

/** M10: booking-linked reviews, the rating summary and club replies. */
@Module({
  imports: [CommunityModule],
  controllers: [BookingReviewController, MyReviewsController, ClubReviewsController, ReviewReplyController],
  providers: [ReviewsService, ReviewsPolicy],
})
export class ReviewsModule {}

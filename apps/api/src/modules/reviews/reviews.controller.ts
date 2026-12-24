import { Body, Controller, Get, Param, Post, Put, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { ApiParam } from '@nestjs/swagger';
import { ClubReviewPage, CreateReviewRequest, PageQuery, ReviewPage, ReviewView, UpsertReplyRequest, Uuid } from '@hobbi/validation';
import { ApiEndpoint } from '../../common/swagger/api-endpoint.decorator.js';
import type { Principal } from '../auth/principal.js';
import { ReviewsPolicy } from './reviews.policy.js';
import { ReviewsService } from './reviews.service.js';

@Controller({ path: 'bookings/:bookingId/review' })
export class BookingReviewController {
  constructor(private readonly reviews: ReviewsService) {}

  @Post()
  @Can(ReviewsPolicy, 'explorer')
  @ApiParam({ name: 'bookingId', description: 'Booking id', schema: { type: 'string', format: 'uuid' } })
  @ApiEndpoint({
    tag: 'Reviews',
    operationId: 'reviews.create',
    summary: 'Review a booking',
    description:
      'BR-REV-1: your own approved booking, once its session has ended (not cancelled), unless the club recorded you as absent. One review per booking, final once posted (Q-14). Rating 1 to 5, optional text up to 2000 characters (BR-REV-2).',
    auth: 'required',
    access: 'The booking’s explorer.',
    success: { status: 201, description: 'The review', schema: ReviewView },
    errors: {
      404: '`NOT_FOUND`: no such booking of yours, or the club is suspended',
      409: '`REVIEW_EXISTS`',
      422: '`REVIEW_NOT_ALLOWED`: not approved, not ended yet, or recorded absent',
    },
  })
  create(@CurrentUser() user: Principal, @Param('bookingId', { schema: Uuid }) bookingId: string, @Body({ schema: CreateReviewRequest }) body: CreateReviewRequest) {
    return this.reviews.create(user, bookingId, body);
  }
}

@Controller({ path: 'me/reviews' })
export class MyReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get()
  @Can(ReviewsPolicy, 'explorer')
  @ApiEndpoint({
    tag: 'Reviews',
    operationId: 'reviews.listMine',
    summary: 'Your reviews',
    description: 'Newest first, with each club’s reply. Reviews removed by Hobbi are listed with their status and no text (Q-52).',
    auth: 'required',
    access: 'Explorer accounts.',
    success: { status: 200, description: 'A page of reviews', schema: ReviewPage },
  })
  list(@CurrentUser() user: Principal, @Query({ schema: PageQuery }) query: PageQuery) {
    return this.reviews.mine(user, query);
  }
}

@Controller({ path: 'clubs/:clubId/reviews' })
export class ClubReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get()
  @Can.Anyone()
  @ApiParam({ name: 'clubId', description: 'Club id', schema: { type: 'string', format: 'uuid' } })
  @ApiEndpoint({
    tag: 'Reviews',
    operationId: 'reviews.listForClub',
    summary: 'A club’s reviews',
    description:
      'Active reviews, newest first, with the rating summary (BR-REV-3). Reviews by suspended authors are left out of both; anonymized authors show as “Deleted user” and still count (Q-50). The summary is the same for everyone; signed-in viewers do not see reviews by someone in a block with them (Q-49).',
    auth: 'optional',
    access: 'Anyone.',
    success: { status: 200, description: 'Reviews and the summary', schema: ClubReviewPage },
    errors: { 404: '`NOT_FOUND`: no such club, or suspended' },
  })
  list(@CurrentUser() user: Principal | null, @Param('clubId', { schema: Uuid }) clubId: string, @Query({ schema: PageQuery }) query: PageQuery) {
    return this.reviews.forClub(user, clubId, query);
  }
}

@Controller({ path: 'reviews/:reviewId/reply' })
export class ReviewReplyController {
  constructor(private readonly reviews: ReviewsService) {}

  @Put()
  @Can(ReviewsPolicy, 'clubAccount')
  @ApiParam({ name: 'reviewId', description: 'Review id', schema: { type: 'string', format: 'uuid' } })
  @ApiEndpoint({
    tag: 'Reviews',
    operationId: 'reviews.upsertReply',
    summary: 'Reply to a review',
    description:
      'The club’s one reply, created or replaced (BR-REV-2). It shows the club, never the staff member. The reviewer is notified of the first reply only. Not for suspended clubs (Q-51).',
    auth: 'required',
    access: 'Staff with `community.moderate` of the reviewed club.',
    success: { status: 200, description: 'The review with the reply', schema: ReviewView },
    errors: { 404: '`NOT_FOUND`: no such review', 422: '`REVIEW_NOT_ALLOWED`: the club is suspended' },
  })
  reply(@CurrentUser() user: Principal, @Param('reviewId', { schema: Uuid }) reviewId: string, @Body({ schema: UpsertReplyRequest }) body: UpsertReplyRequest) {
    return this.reviews.upsertReply(user, reviewId, body.body);
  }
}

import { Module } from '@nestjs/common';
import { AttendanceService } from './attendance.service.js';
import { BookingPolicy } from './booking.policy.js';
import { BookingViews } from './booking-views.js';
import {
  BookingsController,
  ClubBookingsController,
  MyBookingsController,
  SessionBookingsController,
  WaitlistEntriesController,
} from './bookings.controller.js';
import { BookingsService } from './bookings.service.js';
import { BookingsSweeper } from './bookings.sweeper.js';
import { WaitlistsService } from './waitlists.service.js';

/** M5: bookings, waitlists and attendance. Seat counting lives in the global `SeatLedger`. */
@Module({
  controllers: [SessionBookingsController, BookingsController, WaitlistEntriesController, MyBookingsController, ClubBookingsController],
  providers: [BookingsService, WaitlistsService, AttendanceService, BookingViews, BookingsSweeper, BookingPolicy],
  exports: [BookingViews],
})
export class BookingsModule {}

import { Body, Controller, Delete, Get, Header, Param, Post, Put, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { Idempotent } from '@nestjs/idempotency';
import { ApiParam } from '@nestjs/swagger';
import {
  AttendanceView,
  BookingPage,
  BookingView,
  CancelBookingRequest,
  CheckInRequest,
  CheckInResult,
  ClubBookingsQuery,
  CreateBookingRequest,
  MyBookingsQuery,
  MyParticipationQuery,
  MyWaitlistQuery,
  PageQuery,
  ParticipantPage,
  ParticipationList,
  RecordAttendanceRequest,
  RejectBookingRequest,
  SessionWaitlistQuery,
  TicketView,
  Uuid,
  WaitlistEntryPage,
  WaitlistEntryView,
} from '@hobbi/validation';
import { ApiEndpoint } from '../../common/swagger/api-endpoint.decorator.js';
import type { Principal } from '../auth/principal.js';
import { AttendanceService } from './attendance.service.js';
import { BookingPolicy } from './booking.policy.js';
import { BookingsService } from './bookings.service.js';
import { WaitlistsService } from './waitlists.service.js';

const uuidParam = (name: string, description: string) => ApiParam({ name, description, schema: { type: 'string', format: 'uuid' } });
const BOOKING = uuidParam('bookingId', 'Booking id');
const SESSION = uuidParam('sessionId', 'Session id');
const CLUB = uuidParam('clubId', 'Club id');
const ENTRY = uuidParam('entryId', 'Waitlist entry id');

const MANAGER = 'Club staff with `bookings.manage` (the owner always has it).';
const BOOKING_ERRORS = {
  403: '`FORBIDDEN`: club staff without `bookings.manage`, or the wrong side of the booking',
  404: '`NOT_FOUND`: no such booking, or not the caller’s (explorer) or their club’s',
};
const SESSION_STAFF_ERRORS = {
  403: '`FORBIDDEN`: not this club’s staff, or missing `bookings.manage`',
  404: '`NOT_FOUND`: no such session',
};
const ENTRY_ERRORS = {
  403: '`FORBIDDEN`: club staff without `bookings.manage`, or not the waiting person',
  404: '`NOT_FOUND`: no such entry, or not the caller’s (or their club’s)',
};
const ICS_EXAMPLE =
  'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Hobbi//Bookings//EN\r\nBEGIN:VEVENT\r\nUID:booking-4d6f8a0c-2e4b-4c6d-8e0f-1a3c5e7b9d2f@hobbi\r\nDTSTART:20270120T173000Z\r\nDTEND:20270120T190000Z\r\nSUMMARY:Beginner bouldering\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n';

@Controller({ path: 'sessions/:sessionId' })
export class SessionBookingsController {
  constructor(
    private readonly bookings: BookingsService,
    private readonly waitlists: WaitlistsService,
    private readonly attendance: AttendanceService,
  ) {}

  @Post('bookings')
  @Can(BookingPolicy, 'explorer')
  @Idempotent()
  @SESSION
  @ApiEndpoint({
    tag: 'Bookings',
    operationId: 'bookings.create',
    summary: 'Request a booking',
    description:
      'Requests one seat (BR-BKG-1..4). Every booking needs the club’s approval: it starts `pending` and already holds a seat, so overbooking is impossible even under concurrent requests (DATABASE_DESIGN §8). Only scheduled, future sessions of published activities of verified clubs can be booked. A waiting waitlist entry for the session is closed; an open offer must be accepted instead. Payment, if any, happens directly with the club.',
    auth: 'required',
    access: 'Explorer accounts only.',
    idempotencyKey: true,
    success: { status: 201, description: 'The pending booking', schema: BookingView },
    errors: {
      404: '`NOT_FOUND`: no such session, or its activity is not public',
      409: '`SESSION_FULL` (join the waitlist), `BOOKING_EXISTS`, `WAITLIST_OFFER_PENDING`',
      422: '`SESSION_NOT_BOOKABLE`: started, cancelled, or the club cannot take bookings',
    },
  })
  create(
    @CurrentUser() user: Principal,
    @Param('sessionId', { schema: Uuid }) sessionId: string,
    @Body({ schema: CreateBookingRequest }) body: CreateBookingRequest,
  ) {
    return this.bookings.create(user, sessionId, body);
  }

  @Post('waitlist-entries')
  @Can(BookingPolicy, 'explorer')
  @SESSION
  @ApiEndpoint({
    tag: 'Waitlists',
    operationId: 'waitlists.join',
    summary: 'Join the waitlist',
    description:
      'Only for a full session without a booking of yours (BR-WL-1). Entries are served first in, first out: when a seat is freed, the next person is offered it and has until `offerExpiresAt` to accept (12 hours, and never later than 2 hours before the start).',
    auth: 'required',
    access: 'Explorer accounts only.',
    success: { status: 201, description: 'The waiting entry, with its position', schema: WaitlistEntryView },
    errors: {
      404: '`NOT_FOUND`: no such session, or its activity is not public',
      409: '`SESSION_NOT_FULL` (book directly), `BOOKING_EXISTS`, `WAITLIST_ENTRY_EXISTS`',
      422: '`SESSION_NOT_BOOKABLE`',
    },
  })
  join(@CurrentUser() user: Principal, @Param('sessionId', { schema: Uuid }) sessionId: string) {
    return this.waitlists.join(user, sessionId);
  }

  @Get('waitlist-entries')
  @Can.Anyone()
  @SESSION
  @ApiEndpoint({
    tag: 'Waitlists',
    operationId: 'waitlists.listForSession',
    summary: 'List a session’s waitlist',
    description: 'By default the live queue (waiting and offered entries), first in first; or the entries with one `status`.',
    auth: 'required',
    access: MANAGER,
    success: { status: 200, description: 'A page of entries', schema: WaitlistEntryPage },
    errors: SESSION_STAFF_ERRORS,
  })
  listWaitlist(
    @CurrentUser() user: Principal,
    @Param('sessionId', { schema: Uuid }) sessionId: string,
    @Query({ schema: SessionWaitlistQuery }) query: SessionWaitlistQuery,
  ) {
    return this.waitlists.listForSession(user, sessionId, query);
  }

  @Get('participants')
  @Can.Anyone()
  @SESSION
  @ApiEndpoint({
    tag: 'Attendance',
    operationId: 'attendance.listParticipants',
    summary: 'List participants',
    description:
      'Approved bookings of the session, in booking order, with attendance. Phone numbers are included until 7 days after the session ends (BR-BKG-9); deleted accounts show as "Deleted user".',
    auth: 'required',
    access: MANAGER,
    success: { status: 200, description: 'A page of participants', schema: ParticipantPage },
    errors: SESSION_STAFF_ERRORS,
  })
  participants(
    @CurrentUser() user: Principal,
    @Param('sessionId', { schema: Uuid }) sessionId: string,
    @Query({ schema: PageQuery }) query: PageQuery,
  ) {
    return this.attendance.participants(user, sessionId, query);
  }

  @Post('check-ins')
  @Can.Anyone()
  @SESSION
  @ApiEndpoint({
    tag: 'Attendance',
    operationId: 'attendance.checkInByTicket',
    summary: 'Check in a ticket',
    description:
      'Records `present` (method `ticket`) for the approved booking of this session with this ticket code, from 1 hour before the start until 7 days after the end (BR-ATT-2). Checking in twice is harmless: `alreadyCheckedIn` says so.',
    auth: 'required',
    access: MANAGER,
    success: { status: 200, description: 'The participant, checked in', schema: CheckInResult },
    errors: { ...SESSION_STAFF_ERRORS, 422: '`TICKET_NOT_VALID`, `ATTENDANCE_WINDOW_CLOSED`' },
  })
  checkIn(
    @CurrentUser() user: Principal,
    @Param('sessionId', { schema: Uuid }) sessionId: string,
    @Body({ schema: CheckInRequest }) body: CheckInRequest,
  ) {
    return this.attendance.checkIn(user, sessionId, body.ticketCode);
  }
}

@Controller({ path: 'bookings/:bookingId' })
export class BookingsController {
  constructor(
    private readonly bookings: BookingsService,
    private readonly attendance: AttendanceService,
  ) {}

  @Get()
  @Can.Anyone()
  @BOOKING
  @ApiEndpoint({
    tag: 'Bookings',
    operationId: 'bookings.get',
    summary: 'Get a booking',
    description:
      'The explorer sees their own booking, even when the activity was unpublished or the session cancelled. Club staff with `bookings.manage` also get the explorer block, with the phone number per BR-BKG-9.',
    auth: 'required',
    access: 'The explorer who booked, or the club’s staff with `bookings.manage`.',
    success: { status: 200, description: 'The booking', schema: BookingView },
    errors: BOOKING_ERRORS,
  })
  get(@CurrentUser() user: Principal, @Param('bookingId', { schema: Uuid }) bookingId: string) {
    return this.bookings.get(user, bookingId);
  }

  @Post('approve')
  @Can.Anyone()
  @BOOKING
  @ApiEndpoint({
    tag: 'Bookings',
    operationId: 'bookings.approve',
    summary: 'Approve a booking',
    description: 'Pending bookings of sessions that have not started (BR-BKG-6). Issues the ticket and reveals the phone number to staff (BR-BKG-9).',
    auth: 'required',
    access: MANAGER,
    success: { status: 200, description: 'The approved booking', schema: BookingView },
    errors: { ...BOOKING_ERRORS, 409: '`BOOKING_INVALID_STATE`' },
  })
  approve(@CurrentUser() user: Principal, @Param('bookingId', { schema: Uuid }) bookingId: string) {
    return this.bookings.approve(user, bookingId);
  }

  @Post('reject')
  @Can.Anyone()
  @BOOKING
  @ApiEndpoint({
    tag: 'Bookings',
    operationId: 'bookings.reject',
    summary: 'Reject a booking',
    description: 'Pending bookings only. The seat is offered to the next person on the waitlist, or becomes free again.',
    auth: 'required',
    access: MANAGER,
    success: { status: 200, description: 'The rejected booking', schema: BookingView },
    errors: { ...BOOKING_ERRORS, 409: '`BOOKING_INVALID_STATE`' },
  })
  reject(
    @CurrentUser() user: Principal,
    @Param('bookingId', { schema: Uuid }) bookingId: string,
    @Body({ schema: RejectBookingRequest }) body: RejectBookingRequest,
  ) {
    return this.bookings.reject(user, bookingId, body.reason);
  }

  @Post('cancel')
  @Can.Anyone()
  @BOOKING
  @ApiEndpoint({
    tag: 'Bookings',
    operationId: 'bookings.cancel',
    summary: 'Cancel a booking',
    description:
      'A pending or approved booking (BR-BKG-7). The explorer can cancel until the session starts (Q-04); club staff until it ends, and must give a `reason`. The seat goes to the waitlist, or becomes free again.',
    auth: 'required',
    access: 'The explorer who booked, or the club’s staff with `bookings.manage`.',
    success: { status: 200, description: 'The cancelled booking', schema: BookingView },
    errors: { ...BOOKING_ERRORS, 409: '`BOOKING_INVALID_STATE`: already closed, or too late' },
  })
  cancel(
    @CurrentUser() user: Principal,
    @Param('bookingId', { schema: Uuid }) bookingId: string,
    @Body({ schema: CancelBookingRequest }) body: CancelBookingRequest,
  ) {
    return this.bookings.cancel(user, bookingId, body.reason);
  }

  @Get('ticket')
  @Can.Anyone()
  @BOOKING
  @ApiEndpoint({
    tag: 'Bookings',
    operationId: 'bookings.getTicket',
    summary: 'Get the ticket',
    description: 'The ticket code to show (as a QR code) at check-in. Approved bookings only (BR-BKG-10).',
    auth: 'required',
    access: 'The explorer who booked.',
    success: { status: 200, description: 'The ticket', schema: TicketView },
    errors: { ...BOOKING_ERRORS, 409: '`BOOKING_INVALID_STATE`: not approved' },
  })
  ticket(@CurrentUser() user: Principal, @Param('bookingId', { schema: Uuid }) bookingId: string) {
    return this.bookings.ticket(user, bookingId);
  }

  @Get('calendar.ics')
  @Can.Anyone()
  @BOOKING
  @Header('Content-Type', 'text/calendar; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="hobbi-booking.ics"')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    tag: 'Bookings',
    operationId: 'bookings.exportCalendarEvent',
    summary: 'Download a calendar event',
    description: 'An iCalendar (RFC 5545) event in UTC for an approved booking. It never contains phone numbers or email addresses (BR-BKG-10).',
    auth: 'required',
    access: 'The explorer who booked.',
    success: { status: 200, description: 'The event', text: { contentType: 'text/calendar', example: ICS_EXAMPLE } },
    errors: { ...BOOKING_ERRORS, 409: '`BOOKING_INVALID_STATE`: not approved' },
  })
  calendar(@CurrentUser() user: Principal, @Param('bookingId', { schema: Uuid }) bookingId: string): Promise<string> {
    return this.bookings.calendar(user, bookingId);
  }

  @Put('attendance')
  @Can.Anyone()
  @BOOKING
  @ApiEndpoint({
    tag: 'Attendance',
    operationId: 'attendance.recordAttendance',
    summary: 'Record attendance',
    description:
      'Sets `present`, `absent` or `excused` (method `manual`) on an approved booking, from 1 hour before the start until 7 days after the end (BR-ATT-2). Recording again replaces it.',
    auth: 'required',
    access: MANAGER,
    success: { status: 200, description: 'The attendance record', schema: AttendanceView },
    errors: { ...BOOKING_ERRORS, 409: '`BOOKING_INVALID_STATE`: not approved', 422: '`ATTENDANCE_WINDOW_CLOSED`' },
  })
  record(
    @CurrentUser() user: Principal,
    @Param('bookingId', { schema: Uuid }) bookingId: string,
    @Body({ schema: RecordAttendanceRequest }) body: RecordAttendanceRequest,
  ) {
    return this.attendance.record(user, bookingId, body.status);
  }
}

@Controller({ path: 'waitlist-entries/:entryId' })
export class WaitlistEntriesController {
  constructor(private readonly waitlists: WaitlistsService) {}

  @Delete()
  @Can.Anyone()
  @ENTRY
  @ApiEndpoint({
    tag: 'Waitlists',
    operationId: 'waitlists.removeEntry',
    summary: 'Leave the waitlist, or remove an entry',
    description: 'The person leaves (`left`), or club staff remove the entry (`removed`). A seat on offer passes to the next person.',
    auth: 'required',
    access: 'The waiting person, or the club’s staff with `bookings.manage`.',
    success: { status: 204, description: 'Removed' },
    errors: { ...ENTRY_ERRORS, 409: '`WAITLIST_INVALID_STATE`: no longer waiting or offered' },
  })
  async remove(@CurrentUser() user: Principal, @Param('entryId', { schema: Uuid }) entryId: string): Promise<void> {
    await this.waitlists.remove(user, entryId);
  }

  @Post('offer')
  @Can.Anyone()
  @ENTRY
  @ApiEndpoint({
    tag: 'Waitlists',
    operationId: 'waitlists.offerSpot',
    summary: 'Offer a free seat',
    description:
      'Staff offer a free seat to a waiting entry, in any order (BR-WL-4). The offer holds the seat until `offerExpiresAt`. Accepting still creates a pending booking that needs approval.',
    auth: 'required',
    access: MANAGER,
    success: { status: 200, description: 'The offered entry', schema: WaitlistEntryView },
    errors: { ...ENTRY_ERRORS, 409: '`WAITLIST_INVALID_STATE`, `NO_FREE_SEAT`', 422: '`SESSION_NOT_BOOKABLE`: too close to the start, or not bookable' },
  })
  offer(@CurrentUser() user: Principal, @Param('entryId', { schema: Uuid }) entryId: string) {
    return this.waitlists.offer(user, entryId);
  }

  @Post('accept')
  @Can.Anyone()
  @ENTRY
  @ApiEndpoint({
    tag: 'Waitlists',
    operationId: 'waitlists.acceptOffer',
    summary: 'Accept an offer',
    description:
      'Turns the held seat into a `pending` booking for the club to approve (BR-WL-6). An offer past its deadline is closed and its seat passed on (`OFFER_EXPIRED`).',
    auth: 'required',
    access: 'The person the seat was offered to.',
    success: { status: 200, description: 'The new pending booking', schema: BookingView },
    errors: {
      ...ENTRY_ERRORS,
      409: '`WAITLIST_INVALID_STATE`, `OFFER_EXPIRED`, `BOOKING_EXISTS`',
      422: '`SESSION_NOT_BOOKABLE`: the session can no longer be booked',
    },
  })
  accept(@CurrentUser() user: Principal, @Param('entryId', { schema: Uuid }) entryId: string) {
    return this.waitlists.accept(user, entryId);
  }

  @Post('decline')
  @Can.Anyone()
  @ENTRY
  @ApiEndpoint({
    tag: 'Waitlists',
    operationId: 'waitlists.declineOffer',
    summary: 'Decline an offer',
    description: 'The seat passes to the next person on the waitlist, or becomes free again (BR-WL-5).',
    auth: 'required',
    access: 'The person the seat was offered to.',
    success: { status: 200, description: 'The declined entry', schema: WaitlistEntryView },
    errors: { ...ENTRY_ERRORS, 409: '`WAITLIST_INVALID_STATE`' },
  })
  decline(@CurrentUser() user: Principal, @Param('entryId', { schema: Uuid }) entryId: string) {
    return this.waitlists.decline(user, entryId);
  }
}

@Controller({ path: 'me' })
export class MyBookingsController {
  constructor(
    private readonly bookings: BookingsService,
    private readonly waitlists: WaitlistsService,
  ) {}

  @Get('bookings')
  @Can(BookingPolicy, 'explorer')
  @ApiEndpoint({
    tag: 'Bookings',
    operationId: 'bookings.listMine',
    summary: 'My bookings',
    description: 'Newest first by default; `when=upcoming` lists by session start, soonest first, and `when=past` latest first.',
    auth: 'required',
    access: 'Explorer accounts; their own bookings.',
    success: { status: 200, description: 'A page of bookings', schema: BookingPage },
  })
  listBookings(@CurrentUser() user: Principal, @Query({ schema: MyBookingsQuery }) query: MyBookingsQuery) {
    return this.bookings.listMine(user, query);
  }

  @Get('participation')
  @Can(BookingPolicy, 'explorer')
  @ApiEndpoint({
    tag: 'Bookings',
    operationId: 'bookings.participation',
    summary: 'Where I stand on these sessions',
    description:
      'For each listed session, the caller’s latest booking (with attendance) and latest waitlist entry, so every screen shows the same server state. Sessions the caller never booked or queued for are left out. Public activity and session lists stay the same for everyone.',
    auth: 'required',
    access: 'Explorer accounts; their own bookings and entries.',
    success: { status: 200, description: 'One item per session the caller has touched', schema: ParticipationList },
  })
  participation(@CurrentUser() user: Principal, @Query({ schema: MyParticipationQuery }) query: MyParticipationQuery) {
    return this.bookings.participation(user, query.sessionId);
  }

  @Get('waitlist-entries')
  @Can(BookingPolicy, 'explorer')
  @ApiEndpoint({
    tag: 'Waitlists',
    operationId: 'waitlists.listMine',
    summary: 'My waitlist entries',
    description: 'Newest first, with the current `position` while waiting and the deadline of open offers.',
    auth: 'required',
    access: 'Explorer accounts; their own entries.',
    success: { status: 200, description: 'A page of entries', schema: WaitlistEntryPage },
  })
  listWaitlist(@CurrentUser() user: Principal, @Query({ schema: MyWaitlistQuery }) query: MyWaitlistQuery) {
    return this.waitlists.listMine(user, query);
  }
}

@Controller({ path: 'clubs/:clubId/bookings' })
export class ClubBookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Get()
  @Can.Anyone()
  @CLUB
  @ApiEndpoint({
    tag: 'Bookings',
    operationId: 'bookings.listForClub',
    summary: 'List a club’s bookings',
    description: 'The booking queue, oldest first, filterable by status, session and activity. Phones on approved bookings follow BR-BKG-9.',
    auth: 'required',
    access: MANAGER,
    success: { status: 200, description: 'A page of bookings', schema: BookingPage },
    errors: { 403: '`FORBIDDEN`: not this club’s staff, or missing `bookings.manage`', 404: '`NOT_FOUND`: no such club' },
  })
  list(
    @CurrentUser() user: Principal,
    @Param('clubId', { schema: Uuid }) clubId: string,
    @Query({ schema: ClubBookingsQuery }) query: ClubBookingsQuery,
  ) {
    return this.bookings.listForClub(user, clubId, query);
  }
}

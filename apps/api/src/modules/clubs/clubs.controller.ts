import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { ApiParam } from '@nestjs/swagger';
import {
  AcceptInvitationRequest,
  ClubDashboard,
  ClubList,
  ClubSettings,
  ClubView,
  CreateLocationRequest,
  InvitationList,
  InvitationView,
  InviteManagerRequest,
  LocationList,
  LocationView,
  ManagerList,
  RegisterClubRequest,
  UpdateClubRequest,
  UpdateClubSettingsRequest,
  UpdateLocationRequest,
  UpdateManagerPermissionsRequest,
  Uuid,
} from '@hobbi/validation';
import { ApiEndpoint } from '../../common/swagger/api-endpoint.decorator.js';
import { InvitationRequest } from '../../common/throttling/throttling.module.js';
import type { Principal } from '../auth/principal.js';
import { ClubPolicy } from './club.policy.js';
import { ClubsService } from './clubs.service.js';
import { StaffService } from './staff.service.js';

const uuidParam = (name: string, description: string) => ApiParam({ name, description, schema: { type: 'string', format: 'uuid' } });
const CLUB = uuidParam('clubId', 'Club id');
const NOT_STAFF = { 403: '`FORBIDDEN`: not this club’s staff, or missing the permission', 404: '`NOT_FOUND`: no such club' };

@Controller({ path: 'clubs' })
export class ClubsController {
  constructor(
    private readonly clubs: ClubsService,
    private readonly staff: StaffService,
  ) {}

  @Post()
  @Can(ClubPolicy, 'clubAccount')
  @ApiEndpoint({
    tag: 'Clubs',
    operationId: 'clubs.register',
    summary: 'Register a club',
    description:
      'Creates the club with the caller as its owner, default settings and an `inactive` subscription (BR-CLB-1). The slug is derived from the name when omitted. Clubs start unverified: only verified clubs will be able to publish bookable activities.',
    auth: 'required',
    access: 'Club accounts only (explorer and admin accounts get 403).',
    success: { status: 201, description: 'The new club', schema: ClubView },
    errors: { 409: '`CLUB_SLUG_TAKEN`' },
  })
  register(@CurrentUser() user: Principal, @Body({ schema: RegisterClubRequest }) body: RegisterClubRequest) {
    return this.clubs.register(user, body);
  }

  @Get(':clubId')
  @Can.Anyone()
  @CLUB
  @ApiEndpoint({
    tag: 'Discovery',
    operationId: 'discovery.getClub',
    summary: 'Get a club’s public profile',
    description:
      'Public profile with approved logo and cover. `verified` shows the verification badge. The club’s own staff also get `viewer` (their role and permissions) and see images still in moderation. Suspended clubs are hidden from everyone but their staff.',
    auth: 'optional',
    access: 'Anyone.',
    success: { status: 200, description: 'The club', schema: ClubView },
    errors: { 404: '`NOT_FOUND`' },
  })
  get(@CurrentUser() user: Principal | null, @Param('clubId', { schema: Uuid }) clubId: string) {
    return this.clubs.getPublic(user, clubId);
  }

  @Patch(':clubId')
  @Can.Anyone()
  @CLUB
  @ApiEndpoint({
    tag: 'Clubs',
    operationId: 'clubs.updateProfile',
    summary: 'Update the club profile',
    description:
      'Partial update; `null` clears a nullable field. `logoMediaId` and `coverMediaId` must be this club’s uploads with purpose `club_logo` / `club_cover`; they show publicly once moderation approves them.',
    auth: 'required',
    access: 'Club staff with `club.profile` (owners implicitly).',
    success: { status: 200, description: 'The updated club', schema: ClubView },
    errors: { ...NOT_STAFF, 422: '`INVALID_CLUB_MEDIA`' },
  })
  update(
    @CurrentUser() user: Principal,
    @Param('clubId', { schema: Uuid }) clubId: string,
    @Body({ schema: UpdateClubRequest }) body: UpdateClubRequest,
  ) {
    return this.clubs.updateProfile(user, clubId, body);
  }

  @Get(':clubId/dashboard')
  @Can.Anyone()
  @CLUB
  @ApiEndpoint({
    tag: 'Clubs',
    operationId: 'clubs.getDashboard',
    summary: 'Club dashboard',
    description:
      'An operational snapshot for staff: verification status, team and location counts, and (owner only) the subscription. Booking, activity and message sections join as those features land.',
    auth: 'required',
    access: 'Any club staff; the subscription is included for the owner only.',
    success: { status: 200, description: 'Dashboard', schema: ClubDashboard },
    errors: NOT_STAFF,
  })
  dashboard(@CurrentUser() user: Principal, @Param('clubId', { schema: Uuid }) clubId: string) {
    return this.clubs.dashboard(user, clubId);
  }

  // -------------------------------------------------------------- locations

  @Get(':clubId/locations')
  @Can.Anyone()
  @CLUB
  @ApiEndpoint({
    tag: 'Clubs',
    operationId: 'clubs.listLocations',
    summary: 'List the club’s locations',
    description: 'Active (non-archived) venues, used by activities and distance search. Bounded per club, so not paginated.',
    auth: 'optional',
    access: 'Anyone.',
    success: { status: 200, description: 'Locations', schema: LocationList },
    errors: { 404: '`NOT_FOUND`' },
  })
  listLocations(@CurrentUser() user: Principal | null, @Param('clubId', { schema: Uuid }) clubId: string) {
    return this.clubs.listLocations(user, clubId);
  }

  @Post(':clubId/locations')
  @Can.Anyone()
  @CLUB
  @ApiEndpoint({
    tag: 'Clubs',
    operationId: 'clubs.createLocation',
    summary: 'Add a location',
    description: 'Adds a venue with its address and coordinates (coordinates are required for distance search).',
    auth: 'required',
    access: 'Club staff with `club.profile`.',
    success: { status: 201, description: 'The location', schema: LocationView },
    errors: NOT_STAFF,
  })
  createLocation(
    @CurrentUser() user: Principal,
    @Param('clubId', { schema: Uuid }) clubId: string,
    @Body({ schema: CreateLocationRequest }) body: CreateLocationRequest,
  ) {
    return this.clubs.createLocation(user, clubId, body);
  }

  @Patch(':clubId/locations/:locationId')
  @Can.Anyone()
  @CLUB
  @uuidParam('locationId', 'Location id')
  @ApiEndpoint({
    tag: 'Clubs',
    operationId: 'clubs.updateLocation',
    summary: 'Update a location',
    description: 'Partial update of one of the club’s active locations.',
    auth: 'required',
    access: 'Club staff with `club.profile`; the location must belong to this club (otherwise 404).',
    success: { status: 200, description: 'The location', schema: LocationView },
    errors: { ...NOT_STAFF, 404: '`NOT_FOUND`: no such club or location' },
  })
  updateLocation(
    @CurrentUser() user: Principal,
    @Param('clubId', { schema: Uuid }) clubId: string,
    @Param('locationId', { schema: Uuid }) locationId: string,
    @Body({ schema: UpdateLocationRequest }) body: UpdateLocationRequest,
  ) {
    return this.clubs.updateLocation(user, clubId, locationId, body);
  }

  @Delete(':clubId/locations/:locationId')
  @Can.Anyone()
  @CLUB
  @uuidParam('locationId', 'Location id')
  @ApiEndpoint({
    tag: 'Clubs',
    operationId: 'clubs.archiveLocation',
    summary: 'Archive a location',
    description: 'Hides the location from new use; existing sessions keep their address.',
    auth: 'required',
    access: 'Club staff with `club.profile`; the location must belong to this club.',
    success: { status: 204, description: 'Archived' },
    errors: { ...NOT_STAFF, 404: '`NOT_FOUND`: no such club or location' },
  })
  async archiveLocation(
    @CurrentUser() user: Principal,
    @Param('clubId', { schema: Uuid }) clubId: string,
    @Param('locationId', { schema: Uuid }) locationId: string,
  ): Promise<void> {
    await this.clubs.archiveLocation(user, clubId, locationId);
  }

  // --------------------------------------------------------------- settings

  @Get(':clubId/settings')
  @Can.Anyone()
  @CLUB
  @ApiEndpoint({
    tag: 'Clubs',
    operationId: 'clubs.getSettings',
    summary: 'Get club settings',
    description: 'Club-wide settings, such as how community membership requests are handled.',
    auth: 'required',
    access: 'Club staff with `club.profile`.',
    success: { status: 200, description: 'Settings', schema: ClubSettings },
    errors: NOT_STAFF,
  })
  getSettings(@CurrentUser() user: Principal, @Param('clubId', { schema: Uuid }) clubId: string) {
    return this.clubs.getSettings(user, clubId);
  }

  @Patch(':clubId/settings')
  @Can.Anyone()
  @CLUB
  @ApiEndpoint({
    tag: 'Clubs',
    operationId: 'clubs.updateSettings',
    summary: 'Update club settings',
    description: 'Partial update of club-wide settings.',
    auth: 'required',
    access: 'Club staff with `club.profile`.',
    success: { status: 200, description: 'Settings', schema: ClubSettings },
    errors: NOT_STAFF,
  })
  updateSettings(
    @CurrentUser() user: Principal,
    @Param('clubId', { schema: Uuid }) clubId: string,
    @Body({ schema: UpdateClubSettingsRequest }) body: UpdateClubSettingsRequest,
  ) {
    return this.clubs.updateSettings(user, clubId, body);
  }

  // ------------------------------------------------------------------ staff

  @Get(':clubId/managers')
  @Can.Anyone()
  @CLUB
  @ApiEndpoint({
    tag: 'Clubs',
    operationId: 'clubs.listManagers',
    summary: 'List the club’s team',
    description: 'The owner and managers with their permissions (the owner holds all of them).',
    auth: 'required',
    access: 'Any club staff.',
    success: { status: 200, description: 'Team', schema: ManagerList },
    errors: NOT_STAFF,
  })
  listManagers(@CurrentUser() user: Principal, @Param('clubId', { schema: Uuid }) clubId: string) {
    return this.staff.listManagers(user, clubId);
  }

  @Patch(':clubId/managers/:userId')
  @Can.Anyone()
  @CLUB
  @uuidParam('userId', 'Manager user id')
  @ApiEndpoint({
    tag: 'Clubs',
    operationId: 'clubs.updateManagerPermissions',
    summary: 'Set a manager’s permissions',
    description: 'Replaces the manager’s permission set (Q-18). Takes effect on their next request.',
    auth: 'required',
    access: 'The club owner only.',
    success: { status: 200, description: 'Team', schema: ManagerList },
    errors: { ...NOT_STAFF, 404: '`NOT_FOUND`: no such club or manager', 409: '`CANNOT_CHANGE_OWNER`' },
  })
  updatePermissions(
    @CurrentUser() user: Principal,
    @Param('clubId', { schema: Uuid }) clubId: string,
    @Param('userId', { schema: Uuid }) userId: string,
    @Body({ schema: UpdateManagerPermissionsRequest }) body: UpdateManagerPermissionsRequest,
  ) {
    return this.staff.updatePermissions(user, clubId, userId, body.permissions);
  }

  @Delete(':clubId/managers/:userId')
  @Can.Anyone()
  @CLUB
  @uuidParam('userId', 'Manager user id')
  @ApiEndpoint({
    tag: 'Clubs',
    operationId: 'clubs.removeManager',
    summary: 'Remove a manager, or leave the team',
    description: 'The owner removes a manager; a manager may remove themselves. Access ends immediately (BR-CLB-4). The owner cannot be removed (Q-19).',
    auth: 'required',
    access: 'The club owner, or the manager themselves.',
    success: { status: 204, description: 'Removed' },
    errors: { ...NOT_STAFF, 404: '`NOT_FOUND`: no such club or manager', 409: '`OWNER_CANNOT_LEAVE`' },
  })
  async removeManager(
    @CurrentUser() user: Principal,
    @Param('clubId', { schema: Uuid }) clubId: string,
    @Param('userId', { schema: Uuid }) userId: string,
  ): Promise<void> {
    await this.staff.removeManager(user, clubId, userId);
  }

  @Post(':clubId/manager-invitations')
  @Can.Anyone()
  @InvitationRequest()
  @CLUB
  @ApiEndpoint({
    tag: 'Clubs',
    operationId: 'clubs.inviteManager',
    summary: 'Invite a manager by email',
    description:
      'Emails a single-use link valid for 7 days (BR-CLB-3). Only a club account using that email can accept. One pending invitation per address; rate-limited per account per hour.',
    auth: 'required',
    access: 'The club owner only.',
    success: { status: 201, description: 'The invitation (the token is only in the email)', schema: InvitationView },
    errors: { ...NOT_STAFF, 409: '`ALREADY_STAFF` or `INVITATION_EXISTS`' },
  })
  invite(
    @CurrentUser() user: Principal,
    @Param('clubId', { schema: Uuid }) clubId: string,
    @Body({ schema: InviteManagerRequest }) body: InviteManagerRequest,
  ) {
    return this.staff.invite(user, clubId, body);
  }

  @Get(':clubId/manager-invitations')
  @Can.Anyone()
  @CLUB
  @ApiEndpoint({
    tag: 'Clubs',
    operationId: 'clubs.listManagerInvitations',
    summary: 'List manager invitations',
    description: 'The 100 most recent invitations with their status (`expired` once past their expiry).',
    auth: 'required',
    access: 'The club owner only.',
    success: { status: 200, description: 'Invitations', schema: InvitationList },
    errors: NOT_STAFF,
  })
  listInvitations(@CurrentUser() user: Principal, @Param('clubId', { schema: Uuid }) clubId: string) {
    return this.staff.listInvitations(user, clubId);
  }

  @Delete(':clubId/manager-invitations/:invitationId')
  @Can.Anyone()
  @CLUB
  @uuidParam('invitationId', 'Invitation id')
  @ApiEndpoint({
    tag: 'Clubs',
    operationId: 'clubs.revokeManagerInvitation',
    summary: 'Revoke a pending invitation',
    description: 'The emailed link stops working.',
    auth: 'required',
    access: 'The club owner only.',
    success: { status: 204, description: 'Revoked' },
    errors: { ...NOT_STAFF, 404: '`NOT_FOUND`: no such club or pending invitation' },
  })
  async revokeInvitation(
    @CurrentUser() user: Principal,
    @Param('clubId', { schema: Uuid }) clubId: string,
    @Param('invitationId', { schema: Uuid }) invitationId: string,
  ): Promise<void> {
    await this.staff.revokeInvitation(user, clubId, invitationId);
  }
}

@Controller({ path: 'me/clubs' })
export class MyClubsController {
  constructor(private readonly clubs: ClubsService) {}

  @Get()
  @Can(ClubPolicy, 'clubAccount')
  @ApiEndpoint({
    tag: 'Clubs',
    operationId: 'clubs.listMine',
    summary: 'List the clubs I manage',
    description: 'Clubs where the caller is owner or manager, with their role and permissions in `viewer`.',
    auth: 'required',
    access: 'Club accounts only.',
    success: { status: 200, description: 'My clubs', schema: ClubList },
  })
  listMine(@CurrentUser() user: Principal) {
    return this.clubs.listMine(user);
  }
}

@Controller({ path: 'manager-invitations' })
export class ManagerInvitationsController {
  constructor(private readonly staff: StaffService) {}

  @Post('accept')
  @Can(ClubPolicy, 'clubAccount')
  @ApiEndpoint({
    tag: 'Clubs',
    operationId: 'clubs.acceptManagerInvitation',
    summary: 'Accept a manager invitation',
    description:
      'Joins the club as a manager with the invited permissions. The caller’s email must match the invitation; the link works once and expires after 7 days.',
    auth: 'required',
    access: 'Club accounts whose email matches the invitation (Q-01b).',
    success: { status: 200, description: 'The club, with the caller’s new role', schema: ClubView },
    errors: {
      403: '`INVITATION_EMAIL_MISMATCH`, or not a club account',
      409: '`ALREADY_STAFF`',
      422: '`INVITATION_INVALID`: unknown, used, revoked or expired',
    },
  })
  accept(@CurrentUser() user: Principal, @Body({ schema: AcceptInvitationRequest }) body: AcceptInvitationRequest) {
    return this.staff.accept(user, body.token);
  }
}

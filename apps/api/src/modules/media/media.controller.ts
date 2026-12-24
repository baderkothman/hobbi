import { Body, Controller, Delete, Get, Param, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { ApiParam } from '@nestjs/swagger';
import { CreateAppealRequest, InitiateUploadRequest, InitiateUploadResponse, MediaView, Uuid } from '@hobbi/validation';
import { Idempotent } from '@nestjs/idempotency';
import { ApiEndpoint } from '../../common/swagger/api-endpoint.decorator.js';
import { MediaUploadRequest } from '../../common/throttling/throttling.module.js';
import type { Principal } from '../auth/principal.js';
import { MediaService } from './media.service.js';

const MEDIA_ID = { name: 'mediaId', description: 'Media id', schema: { type: 'string', format: 'uuid' } } as const;

@Controller({ path: 'media' })
export class MediaController {
  constructor(private readonly media: MediaService) {}

  @Post('uploads')
  @Can.Anyone()
  @MediaUploadRequest()
  // Replays hand back the same presigned URL, so they are kept well inside its ~10 minute life.
  @Idempotent({ ttl: '5m' })
  @ApiEndpoint({
    tag: 'Media',
    operationId: 'media.initiateUpload',
    idempotencyKey: true,
    summary: 'Start an upload',
    description: [
      'Declares what will be uploaded and returns a presigned `PUT` for one server-chosen key in the private bucket, valid for about 10 minutes. Send the bytes there with exactly the returned headers, then call `POST /v1/media/{mediaId}/complete`.',
      '',
      '**Rules (BR-MED-1, Q-12):** `avatar` (yours); `club_logo` and `club_cover` (JPEG, PNG or WebP up to 10 MB; needs `clubId` and the `club.profile` permission); `activity_cover` (same types; needs `activities.manage`); `verification_document` (PDF, JPEG or PNG up to 10 MB; club owner only; never public, skips public moderation). Further purposes open with their features. Uploads are rate-limited per account per hour.',
    ].join('\n'),
    auth: 'required',
    access: 'Any signed-in account for `avatar`; club purposes need the club role above (404 unknown club, 403 missing role).',
    success: { status: 201, description: 'Media created; upload to the presigned URL', schema: InitiateUploadResponse },
    errors: { 404: '`NOT_FOUND`: unknown club', 422: '`MEDIA_TYPE_NOT_ALLOWED` or `MEDIA_TOO_LARGE`' },
  })
  initiate(@CurrentUser() user: Principal, @Body({ schema: InitiateUploadRequest }) body: InitiateUploadRequest) {
    return this.media.initiateUpload(user, body);
  }

  @Post(':mediaId/complete')
  @Can.Anyone()
  @ApiParam(MEDIA_ID)
  @ApiEndpoint({
    tag: 'Media',
    operationId: 'media.completeUpload',
    summary: 'Finish an upload',
    description: [
      'The server verifies the stored object: it exists, has exactly the declared size, its magic bytes match the declared type, and image dimensions (≤ 8192 px) or video duration (≤ 60 s) are within limits. Images then have their metadata removed losslessly: EXIF (including GPS location), XMP, IPTC, comments and appended data go, and only the orientation tag is kept (Q-23). `sizeBytes` reflects the stored file. On success the media enters moderation (`pending_moderation`); only its owner can see it until it is approved. On failure the object is deleted and the media is `failed`.',
      '',
      'Exactly one request validates an upload; concurrent calls return the media with status `uploaded` while validation runs. Idempotent once validated.',
    ].join('\n'),
    auth: 'required',
    access: 'Personal media: the uploader. Club media: the club role its purpose needs (`club.profile`, or the owner for documents). Others get 404.',
    success: { status: 200, description: 'Validated and queued for moderation', schema: MediaView },
    errors: {
      404: '`NOT_FOUND`',
      409: '`MEDIA_INVALID_STATE`: the upload already failed validation',
      422: '`UPLOAD_NOT_FOUND` (nothing uploaded yet) or `MEDIA_VALIDATION_FAILED` (with the reason)',
    },
  })
  complete(@CurrentUser() user: Principal, @Param('mediaId', { schema: Uuid }) mediaId: string) {
    return this.media.completeUpload(user, mediaId);
  }

  @Get(':mediaId')
  @Can.Anyone()
  @ApiParam(MEDIA_ID)
  @ApiEndpoint({
    tag: 'Media',
    operationId: 'media.get',
    summary: 'Get media and a download link',
    description:
      'Media is never public: `url` is a presigned link valid for about 15 minutes, issued after the access check (BR-MED-5). The owner sees their media in any live state (failed media shows `failureReason`, without a link). Club staff with `club.profile` see their club’s logo and cover before approval; the club owner sees its verification documents. Others see only approved media of a public purpose (avatars, club logos and covers). Everything else answers 404.',
    auth: 'optional',
    access: 'The uploader always; club staff per the rules above; anyone for approved public media. Otherwise 404.',
    success: { status: 200, description: 'The media', schema: MediaView },
    errors: { 404: '`NOT_FOUND`: no such media, or not visible to the caller' },
  })
  get(@CurrentUser() user: Principal | null, @Param('mediaId', { schema: Uuid }) mediaId: string) {
    return this.media.get(user, mediaId);
  }

  @Delete(':mediaId')
  @Can.Anyone()
  @ApiParam(MEDIA_ID)
  @ApiEndpoint({
    tag: 'Media',
    operationId: 'media.delete',
    summary: 'Delete my media',
    description: 'Deletes the stored object and removes the media from wherever it is used (avatar, club logo or cover). Verification documents of an open request cannot be deleted.',
    auth: 'required',
    access: 'Personal media: the uploader. Club media: the club role its purpose needs. Not visible: 404; visible but not yours to manage: 403.',
    success: { status: 204, description: 'Deleted' },
    errors: { 403: '`FORBIDDEN`', 404: '`NOT_FOUND`', 409: '`MEDIA_INVALID_STATE`: part of an open verification request' },
  })
  async delete(@CurrentUser() user: Principal, @Param('mediaId', { schema: Uuid }) mediaId: string): Promise<void> {
    await this.media.delete(user, mediaId);
  }

  @Post(':mediaId/appeals')
  @Can.Anyone()
  @ApiParam(MEDIA_ID)
  @ApiEndpoint({
    tag: 'Media',
    operationId: 'media.createAppeal',
    summary: 'Appeal a moderation rejection',
    description:
      'Returns rejected media to the moderation queue with your statement. Each media can be appealed once; the decision on the appeal is final (BR-MED-6). Rejected media that is not appealed is deleted after the appeal window (30 days).',
    auth: 'required',
    access: 'The owner only; other accounts get 404.',
    success: { status: 201, description: 'Appeal opened', schema: MediaView },
    errors: { 404: '`NOT_FOUND`', 409: '`APPEAL_NOT_ALLOWED`: not rejected, or already appealed' },
  })
  appeal(
    @CurrentUser() user: Principal,
    @Param('mediaId', { schema: Uuid }) mediaId: string,
    @Body({ schema: CreateAppealRequest }) body: CreateAppealRequest,
  ) {
    return this.media.createAppeal(user, mediaId, body.statement);
  }
}

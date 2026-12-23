import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import { API_TAGS, SECURITY_BEARER, SECURITY_COOKIE, type ApiTag } from './api-endpoint.decorator.js';

const TAG_DESCRIPTIONS: Record<ApiTag, string> = {
  Authentication: 'Identity and sessions',
  Accounts: 'Profile and preferences',
  Discovery: 'Search and recommendations',
  Activities: 'Activity management',
  Bookings: 'Booking lifecycle',
  Waitlists: 'Waitlist operations',
  Attendance: 'Participant management',
  Social: 'Follows and connections',
  Community: 'Posts, stories and memberships',
  Messaging: 'Conversations and messages',
  Notifications: 'Notifications and devices',
  Reviews: 'Ratings and reviews',
  Media: 'Uploads and media access',
  'Safety & Reports': 'Reporting and blocking',
  Clubs: 'Club management',
  Verification: 'Club verification',
  Subscriptions: 'Club subscription status',
  Campaigns: 'Audience campaigns',
  Analytics: 'Statistics and analytics',
  Exports: 'CSV exports',
  Administration: 'Platform administration',
  Health: 'System health',
};

const API_DESCRIPTION = `
The Hobbi REST API, the single source of business data for the Hobbi web and mobile apps.

* **Versioning:** every business route lives under \`/v1\`. \`/health/*\` and \`/docs\` are version-neutral.
* **Authentication:** web clients use the \`__Host-sid\` session cookie (send requests with
  \`credentials: 'include'\` from an allowed origin); native clients send \`Authorization: Bearer <access token>\`
  and rotate refresh tokens through \`POST /v1/auth/token/refresh\`.
* **Errors:** \`application/problem+json\` (RFC 9457) with a stable \`code\`.
* **Pagination:** cursor-based: \`?limit=&cursor=\` → \`{ data, page: { nextCursor, hasMore } }\`.
* **Times:** ISO 8601 in UTC (\`Z\`).
`.trim();

export function buildOpenApiDocument(app: INestApplication, version: string): OpenAPIObject {
  const builder = new DocumentBuilder()
    .setTitle('Hobbi API')
    .setDescription(API_DESCRIPTION)
    .setVersion(version)
    .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }, SECURITY_BEARER)
    .addCookieAuth('__Host-sid', { type: 'apiKey', in: 'cookie', name: '__Host-sid' }, SECURITY_COOKIE);
  for (const tag of API_TAGS) builder.addTag(tag, TAG_DESCRIPTIONS[tag]);

  const document = SwaggerModule.createDocument(app, builder.build(), {
    // Tags come only from @ApiEndpoint, never from controller class names.
    autoTagControllers: false,
    // Explicit operationIds are mandatory; this fallback makes a missing one obvious in tests.
    operationIdFactory: (controllerKey, methodKey) => `MISSING_OPERATION_ID.${controllerKey}.${methodKey}`,
  });
  return normalizeDocument(document);
}

const PROBLEM_REF = '#/components/schemas/ProblemDetails';

/** Problem-details error responses are served as `application/problem+json`; other error bodies keep JSON. */
function normalizeDocument(document: OpenAPIObject): OpenAPIObject {
  for (const pathItem of Object.values(document.paths)) {
    for (const operation of Object.values(pathItem)) {
      if (!operation || typeof operation !== 'object' || !('responses' in operation)) continue;
      for (const [status, response] of Object.entries(operation.responses ?? {})) {
        const content = (response as { content?: Record<string, { schema?: { $ref?: string } }> }).content;
        if (Number(status) >= 400 && content?.['application/json']?.schema?.$ref === PROBLEM_REF) {
          content['application/problem+json'] = content['application/json'];
          delete content['application/json'];
        }
      }
    }
  }
  return document;
}

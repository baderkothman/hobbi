/**
 * Drizzle schema, one file per domain (ARCHITECTURE §5). Tables are added by the milestone that
 * owns them, each with a reviewed migration in `apps/api/drizzle/`.
 */
export * from './enums.js';
export * from './identity.js';
export * from './catalog.js';
export * from './media.js';
export * from './clubs.js';
export * from './activities.js';
export * from './bookings.js';
export * from './notifications.js';
export * from './social.js';
export * from './messaging.js';
export * from './community.js';
export * from './platform.js';
export * from './campaigns.js';

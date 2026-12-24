/**
 * Public, non-secret configuration. `NEXT_PUBLIC_*` values are inlined at build time.
 * The API URL falls back to the local API only in development; a production build without it
 * fails at the first API call instead of silently calling localhost.
 */
export function apiBaseUrl(): string {
  const url = process.env.NEXT_PUBLIC_API_URL;
  if (url) return url.replace(/\/+$/, '');
  if (process.env.NODE_ENV !== 'production') return 'http://localhost:3002';
  throw new Error('NEXT_PUBLIC_API_URL is not set');
}

/** The development component gallery is never served by production builds. */
export const devGalleryEnabled = process.env.NODE_ENV !== 'production' || process.env.NEXT_PUBLIC_DEV_GALLERY === 'true';

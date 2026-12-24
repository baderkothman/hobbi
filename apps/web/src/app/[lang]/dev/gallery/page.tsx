import { notFound } from 'next/navigation';
import { devGalleryEnabled } from '@/lib/env';
import { Gallery } from './gallery';

/** X03: development-only component gallery. Production builds answer 404. */
export default function GalleryPage() {
  if (!devGalleryEnabled) notFound();
  return <Gallery />;
}

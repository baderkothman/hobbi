'use client';

import { useParams } from 'next/navigation';
import { ActivityEditor } from '@/features/club/activity-editor';

/** C08 (create). */
export default function NewActivityPage() {
  const { clubId } = useParams<{ clubId: string }>();
  return <ActivityEditor clubId={clubId} />;
}

'use client';

import { useParams } from 'next/navigation';
import { Page, QueryView } from '@/components/kit';
import { ActivityEditor } from '@/features/club/activity-editor';
import { useActivity } from '@/features/club/hooks';

/** C08 (edit). Staff with `activities.manage` see drafts and unpublished activities too. */
export default function EditActivityPage() {
  const { clubId, activityId } = useParams<{ clubId: string; activityId: string }>();
  const activity = useActivity(activityId);
  return (
    <QueryView query={activity} skeleton={<Page>{null}</Page>}>
      {(a) => <ActivityEditor clubId={clubId} activity={a} />}
    </QueryView>
  );
}

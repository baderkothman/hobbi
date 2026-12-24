import { apiKey, unwrap } from '@hobbi/api-client';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { ActivityIndicator } from 'react-native';
import { ActivityEditor } from '@/features/activity-editor';
import { useMyClub } from '@/features/club';
import { api } from '@/lib/session';

/** C08 (edit). */
export default function EditActivity() {
  const { activityId } = useLocalSearchParams<{ activityId: string }>();
  const club = useMyClub().club;
  const params = { path: { activityId } };
  const activity = useQuery({ queryKey: apiKey('/v1/activities/{activityId}', params), queryFn: () => unwrap(api.GET('/v1/activities/{activityId}', { params })) });
  return club && activity.data ? <ActivityEditor clubId={club.id} activity={activity.data} /> : <ActivityIndicator style={{ marginTop: 120 }} />;
}

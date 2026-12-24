import { ActivityIndicator } from 'react-native';
import { ActivityEditor } from '@/features/activity-editor';
import { useMyClub } from '@/features/club';

/** C08 (new). */
export default function NewActivity() {
  const club = useMyClub().club;
  return club ? <ActivityEditor clubId={club.id} /> : <ActivityIndicator style={{ marginTop: 120 }} />;
}

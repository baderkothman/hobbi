import { ActivityIndicator } from 'react-native';
import { useMyClub } from '@/features/club';
import { Inbox } from '@/features/messaging';

/** C18 on native: the club's inbox (first club; no switcher yet). Replies are sent as the club. */
export default function ClubInbox() {
  const club = useMyClub().club;
  return club ? <Inbox asClubId={club.id} /> : <ActivityIndicator style={{ marginTop: 120 }} />;
}

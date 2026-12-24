import { useLocalSearchParams } from 'expo-router';
import { Thread } from '@/features/messaging';

/** E19 on native (also the club's threads, C18). */
export default function Conversation() {
  const { conversationId } = useLocalSearchParams<{ conversationId: string }>();
  return <Thread conversationId={conversationId} />;
}

'use client';

import { useParams } from 'next/navigation';
import { MessagesSplit } from '@/features/messaging/messages-split';
import { useI18n } from '@/lib/i18n-context';

/** C18 thread (E19 as the club), beside the club's inbox on wide screens. */
export default function ClubConversation() {
  const { clubId, conversationId } = useParams<{ clubId: string; conversationId: string }>();
  const { locale } = useI18n();
  return <MessagesSplit asClubId={clubId} base={`/${locale}/club/${clubId}/messages`} conversationId={conversationId} />;
}

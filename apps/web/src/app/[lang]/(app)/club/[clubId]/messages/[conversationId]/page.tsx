'use client';

import { useParams } from 'next/navigation';
import { Thread } from '@/features/messaging/thread';
import { useI18n } from '@/lib/i18n-context';

/** C18 thread (E19 as the club). */
export default function ClubConversation() {
  const { clubId, conversationId } = useParams<{ clubId: string; conversationId: string }>();
  const { locale } = useI18n();
  return <Thread conversationId={conversationId} backHref={`/${locale}/club/${clubId}/messages`} />;
}

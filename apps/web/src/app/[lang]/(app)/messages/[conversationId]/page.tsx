'use client';

import { useParams } from 'next/navigation';
import { Thread } from '@/features/messaging/thread';
import { useI18n } from '@/lib/i18n-context';

/** E19. */
export default function Conversation() {
  const { conversationId } = useParams<{ conversationId: string }>();
  const { locale } = useI18n();
  return <Thread conversationId={conversationId} backHref={`/${locale}/messages`} />;
}

'use client';

import { useParams } from 'next/navigation';
import { MessagesSplit } from '@/features/messaging/messages-split';
import { useI18n } from '@/lib/i18n-context';

/** E19, beside the inbox on wide screens. */
export default function Conversation() {
  const { conversationId } = useParams<{ conversationId: string }>();
  const { locale } = useI18n();
  return <MessagesSplit base={`/${locale}/messages`} conversationId={conversationId} />;
}

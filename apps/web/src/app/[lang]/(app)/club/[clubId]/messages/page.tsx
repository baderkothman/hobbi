'use client';

import { useParams } from 'next/navigation';
import { MessagesSplit } from '@/features/messaging/messages-split';
import { useI18n } from '@/lib/i18n-context';

/** C18: the club's inbox; replies are sent as the club (BR-MSG-2). */
export default function ClubInbox() {
  const { clubId } = useParams<{ clubId: string }>();
  const { locale } = useI18n();
  return <MessagesSplit asClubId={clubId} base={`/${locale}/club/${clubId}/messages`} />;
}

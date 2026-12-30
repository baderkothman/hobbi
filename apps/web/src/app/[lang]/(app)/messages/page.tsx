'use client';

import { MessagesSplit } from '@/features/messaging/messages-split';
import { useI18n } from '@/lib/i18n-context';

/** E18. */
export default function Messages() {
  const { locale } = useI18n();
  return <MessagesSplit base={`/${locale}/messages`} />;
}

'use client';

import { Inbox } from '@/features/messaging/inbox';
import { useI18n } from '@/lib/i18n-context';

/** E18. */
export default function Messages() {
  const { locale } = useI18n();
  return <Inbox hrefFor={(id) => `/${locale}/messages/${id}`} />;
}

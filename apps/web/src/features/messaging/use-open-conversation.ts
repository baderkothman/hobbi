'use client';

import { unwrap } from '@hobbi/api-client';
import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

/** Opens (or creates) the one conversation with a person or a club (BR-MSG-1) and goes to it. */
export function useOpenConversation() {
  const { locale, errorMessage } = useI18n();
  const router = useRouter();
  return useMutation({
    mutationFn: (to: { userId: string } | { clubId: string }) => unwrap(api().POST('/v1/conversations', { body: to })),
    onSuccess: (c) => router.push(`/${locale}/messages/${c.id}`),
    onError: (e) => toast.error(errorMessage(e)),
  });
}

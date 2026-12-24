'use client';

import { unwrap } from '@hobbi/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { toast } from 'sonner';
import { ArchArt, ErrorState, PageSkeleton } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { api, meKey, useMe } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';
import { homePath, useSignOut } from '@/lib/session';

/**
 * A09: the restricted session of an account awaiting deletion (BR-ACC-8). Only cancelling the
 * deletion, signing out and session management are allowed; every other route answers 403.
 */
export default function PendingDeletionPage() {
  const { m, f, locale, formatDateTime, errorMessage } = useI18n();
  const me = useMe();
  const router = useRouter();
  const queryClient = useQueryClient();
  const signOut = useSignOut();
  const keep = useMutation({
    mutationFn: () => unwrap(api().DELETE('/v1/me/deletion')),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: meKey });
      toast.success(m.pendingDeletion.kept);
      router.replace(homePath(locale));
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  useEffect(() => {
    if (me.data && me.data.status !== 'pending_deletion') router.replace(homePath(locale));
    if (me.isError) router.replace(`/${locale}/sign-in`);
  }, [me.data, me.isError, router, locale]);

  if (me.isPending) return <PageSkeleton />;
  if (me.isError) return <ErrorState error={me.error} />;
  const scheduled = me.data.deletion?.scheduledFor;

  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-5 p-6 text-center">
      <ArchArt />
      <h1 className="text-2xl font-semibold">{m.pendingDeletion.title}</h1>
      {scheduled ? <p className="text-muted-foreground">{f(m.pendingDeletion.body, { date: formatDateTime(scheduled, { dateStyle: 'long' }) })}</p> : null}
      <div className="flex w-full flex-col gap-3">
        <Button size="lg" onClick={() => keep.mutate()} disabled={keep.isPending}>
          {keep.isPending ? <Spinner data-icon="inline-start" /> : null}
          {m.pendingDeletion.keep}
        </Button>
        <Button variant="ghost" onClick={() => signOut.mutate()} disabled={signOut.isPending}>
          {m.common.signOut}
        </Button>
      </div>
    </main>
  );
}

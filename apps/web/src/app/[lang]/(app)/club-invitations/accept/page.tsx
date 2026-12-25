'use client';

import { apiKey, unwrap } from '@hobbi/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { Page, PageHeader } from '@/components/kit';
import { CLUB_STORAGE } from '@/components/shell/shells';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { api, useMe } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

/**
 * A07: the emailed manager invitation (`?token=`). A signed-out visitor signs in first and returns
 * here with the token. Only a club account whose email matches can accept (BR-CLB-3); the API
 * refuses the rest. On native the link opens this web page (G-09).
 */
export default function AcceptInvitation() {
  const { m, f, locale, errorMessage } = useI18n();
  const router = useRouter();
  const queryClient = useQueryClient();
  const token = useSearchParams().get('token') ?? '';
  const me = useMe();
  const accept = useMutation({
    mutationFn: () => unwrap(api().POST('/v1/manager-invitations/accept', { body: { token } })),
    onSuccess: async (club) => {
      toast.success(f(m.recovery.accepted, { club: club.name }));
      try {
        localStorage.setItem(CLUB_STORAGE, club.id);
      } catch {
        /* storage unavailable */
      }
      await queryClient.invalidateQueries({ queryKey: apiKey('/v1/me/clubs') });
      router.replace(`/${locale}/club/${club.id}`);
    },
  });
  const isClub = me.data?.accountType === 'club';
  return (
    <Page>
      <PageHeader title={m.recovery.inviteTitle} lead={m.recovery.inviteLead} />
      {token.length < 16 ? (
        <Alert variant="destructive" role="alert" data-testid="invite-missing">
          <AlertDescription>{m.recovery.missingToken}</AlertDescription>
        </Alert>
      ) : !isClub ? (
        <Alert role="alert" data-testid="invite-wrong-account">
          <AlertDescription>{m.recovery.inviteWrongAccount}</AlertDescription>
        </Alert>
      ) : (
        <>
          {accept.error ? (
            <Alert variant="destructive" role="alert" data-testid="invite-error">
              <AlertDescription>{errorMessage(accept.error)}</AlertDescription>
            </Alert>
          ) : null}
          <Button className="self-start" disabled={accept.isPending} onClick={() => accept.mutate()} data-testid="invite-accept">
            {m.recovery.accept}
          </Button>
        </>
      )}
      <Link href={`/${locale}/home`} className="self-start text-sm font-medium underline-offset-4 hover:underline">
        {m.common.back}
      </Link>
    </Page>
  );
}

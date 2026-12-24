'use client';

import { apiKey, unwrap } from '@hobbi/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckIcon, MessageCircleIcon } from 'lucide-react';
import { useParams } from 'next/navigation';
import { toast } from 'sonner';
import { Page, PageHeader, QueryView, useFormat } from '@/components/kit';
import { Button } from '@/components/ui/button';
import { useOpenConversation } from '@/features/messaging/use-open-conversation';
import { api, useMe } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

/**
 * E16 (minimal for J5): name, bio, counts, follow and message. Block and report arrive with J7;
 * connections (E17) and posts later. Club accounts never follow people.
 */
export default function Person() {
  const { userId } = useParams<{ userId: string }>();
  const { m, f, errorMessage } = useI18n();
  const fmt = useFormat();
  const me = useMe();
  const queryClient = useQueryClient();
  const params = { path: { userId } };
  const person = useQuery({ queryKey: apiKey('/v1/users/{userId}', params), queryFn: () => unwrap(api().GET('/v1/users/{userId}', { params })) });
  const refresh = () => queryClient.invalidateQueries({ queryKey: apiKey('/v1/users/{userId}', params) });
  const follow = useMutation({ mutationFn: () => unwrap(api().PUT('/v1/users/{userId}/follow', { params })), onSuccess: refresh, onError: (e) => toast.error(errorMessage(e)) });
  const unfollow = useMutation({ mutationFn: () => unwrap(api().DELETE('/v1/users/{userId}/follow', { params })), onSuccess: refresh, onError: (e) => toast.error(errorMessage(e)) });
  const open = useOpenConversation();
  const isExplorer = me.data?.accountType === 'explorer';
  return (
    <Page>
      <QueryView query={person}>
        {(p) => (
          <>
            <PageHeader
              title={<bdi>{p.displayName}</bdi>}
              lead={
                <>
                  {f(m.person.followers, { n: fmt.number(p.followerCount) })} · {f(m.person.following, { n: fmt.number(p.followingCount) })}
                  {p.viewer.followsYou ? ` · ${m.person.followsYou}` : ''}
                </>
              }
            />
            {p.bio ? (
              <p className="max-w-[65ch] whitespace-pre-line" dir="auto">
                {p.bio}
              </p>
            ) : null}
            {isExplorer && !p.viewer.self ? (
              <div className="flex flex-wrap gap-2">
                {p.viewer.following ? (
                  <Button variant="secondary" onClick={() => unfollow.mutate()} disabled={unfollow.isPending} data-testid="person-unfollow">
                    <CheckIcon data-icon="inline-start" aria-hidden />
                    {m.person.unfollow}
                  </Button>
                ) : (
                  <Button onClick={() => follow.mutate()} disabled={follow.isPending} data-testid="person-follow">
                    {m.person.follow}
                  </Button>
                )}
                <Button variant="secondary" onClick={() => open.mutate({ userId })} disabled={open.isPending} data-testid="person-message">
                  <MessageCircleIcon data-icon="inline-start" aria-hidden />
                  {m.person.message}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </QueryView>
    </Page>
  );
}

'use client';

import { flattenPages, unwrap } from '@hobbi/api-client';
import { useMutation } from '@tanstack/react-query';
import { useParams, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { Page, PageHeader, useFormat } from '@/components/kit';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useClubActivities, useSessions } from '@/features/club/hooks';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

const ALL = 'all';

/**
 * C13: one message from the club to every approved participant of an activity, or of one session
 * (BR-MSG-6), delivered into each participant's conversation with the club. Opened from an
 * activity's schedule with `?activityId=`.
 */
export default function Broadcast() {
  const { clubId } = useParams<{ clubId: string }>();
  const search = useSearchParams();
  const { m, f, errorMessage } = useI18n();
  const fmt = useFormat();
  const activities = useClubActivities(clubId, 'published');
  const [activityId, setActivityId] = useState(search.get('activityId') ?? '');
  const [sessionId, setSessionId] = useState(ALL);
  const [body, setBody] = useState('');
  // Recent sessions count too (ended less than 7 days ago).
  const [from] = useState(() => new Date(Date.now() - 7 * 86_400_000).toISOString().replace(/\.\d+Z$/, 'Z'));
  const sessions = useSessions(activityId, { from });
  const send = useMutation({
    mutationFn: () =>
      unwrap(
        api().POST('/v1/activities/{activityId}/broadcasts', {
          params: { path: { activityId } },
          body: { body: body.trim(), ...(sessionId !== ALL ? { sessionId } : {}) },
        }),
      ),
    onSuccess: (r) => {
      setBody('');
      toast.success(r.recipientCount > 0 ? f(m.clubGrow.broadcastSent, { n: fmt.number(r.recipientCount) }) : m.clubGrow.noRecipients);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const activityList = flattenPages(activities.data?.pages);
  const sessionList = activityId ? flattenPages(sessions.data?.pages).filter((s) => s.status !== 'cancelled') : [];
  return (
    <Page>
      <PageHeader title={m.clubGrow.broadcastTitle} lead={m.clubGrow.broadcastLead} />
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          send.mutate();
        }}
      >
        <Field>
          <FieldLabel htmlFor="bc-activity">{m.clubGrow.activity}</FieldLabel>
          <Select
            value={activityId}
            onValueChange={(v) => {
              setActivityId(v);
              setSessionId(ALL);
            }}
          >
            <SelectTrigger id="bc-activity" className="min-h-10" data-testid="broadcast-activity">
              <SelectValue placeholder={m.clubGrow.pickActivity} />
            </SelectTrigger>
            <SelectContent>
              {activityList.map((a) => (
                <SelectItem key={a.id} value={a.id}>
                  {a.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {activityId ? (
          <Field>
            <FieldLabel htmlFor="bc-session">{m.clubGrow.session}</FieldLabel>
            <Select value={sessionId} onValueChange={setSessionId}>
              <SelectTrigger id="bc-session" className="min-h-10" data-testid="broadcast-session">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{m.clubGrow.allSessions}</SelectItem>
                {sessionList.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {fmt.sessionTime(s.startsAt, s.timezone)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        ) : null}
        <Field>
          <FieldLabel htmlFor="bc-body">{m.clubGrow.message}</FieldLabel>
          <Textarea id="bc-body" value={body} onChange={(e) => setBody(e.target.value)} maxLength={2000} rows={5} dir="auto" data-testid="broadcast-body" />
        </Field>
        <Button type="submit" className="self-start" disabled={!activityId || body.trim().length === 0 || send.isPending} data-testid="broadcast-send">
          {m.clubGrow.sendBroadcast}
        </Button>
      </form>
    </Page>
  );
}

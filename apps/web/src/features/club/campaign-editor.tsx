'use client';

import { apiKey, flattenPages, unwrap, type components } from '@hobbi/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmButton, useFormat } from '@/components/kit';
import { StatusBadge } from '@/components/status-badge';
import { AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';
import { useClubActivities, useSessions } from './hooks';

type S = components['schemas'];
type Campaign = S['CampaignView'];
type Type = S['CampaignType'];
type Audience = S['CampaignAudience'];
const TYPES: Type[] = ['announcement', 'promotion', 'activity_reminder'];
const AUDIENCES: Audience[] = ['followers', 'members', 'past_participants', 'session_participants'];
const NONE = 'none';

/**
 * The contract's rule (campaignShapeIssue, Q-16/Q-56): promotions go to followers only; a reminder goes
 * to the participants of one session; announcements may use any audience.
 */
const audiencesFor = (type: Type): Audience[] => (type === 'promotion' ? ['followers'] : type === 'activity_reminder' ? ['session_participants'] : AUDIENCES);
const needsSession = (type: Type, audience: Audience) => type === 'activity_reminder' || audience === 'session_participants';

/** `datetime-local` value in local time, a few minutes ahead. */
const soonLocal = () => {
  const d = new Date(Date.now() + 15 * 60_000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

/**
 * C20: write a campaign and keep it as a draft; a draft can be edited, sent now, scheduled or
 * deleted, and a scheduled one cancelled (BR-CMP-3). Anything else is read-only.
 */
export function CampaignEditor({ clubId, campaign }: { clubId: string; campaign?: Campaign }) {
  const { m, f, locale, catalog, errorMessage } = useI18n();
  const fmt = useFormat();
  const router = useRouter();
  const queryClient = useQueryClient();
  const editable = !campaign || campaign.status === 'draft';
  const [type, setType] = useState<Type>(campaign?.type ?? 'announcement');
  const [audience, setAudience] = useState<Audience>(campaign?.audience ?? 'followers');
  const [title, setTitle] = useState(campaign?.title ?? '');
  const [body, setBody] = useState(campaign?.body ?? '');
  const [activityId, setActivityId] = useState(campaign?.activityId ?? NONE);
  const [sessionId, setSessionId] = useState(campaign?.sessionId ?? NONE);
  const [scheduleAt, setScheduleAt] = useState(soonLocal);
  const activities = useClubActivities(clubId, 'published');
  const [from] = useState(() => new Date().toISOString().replace(/\.\d+Z$/, 'Z'));
  const sessions = useSessions(activityId === NONE ? '' : activityId, { from });
  const sessionNeeded = needsSession(type, audience);
  const valid = title.trim().length > 0 && body.trim().length > 0 && (!sessionNeeded || sessionId !== NONE);
  const listHref = `/${locale}/club/${clubId}/campaigns`;
  const refresh = () => queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/campaigns') });
  const onError = (e: unknown) => toast.error(errorMessage(e));
  const input = () => ({
    type,
    audience,
    title: title.trim(),
    body: body.trim(),
    ...(activityId !== NONE ? { activityId } : {}),
    ...(sessionNeeded && sessionId !== NONE ? { sessionId } : {}),
  });

  const save = useMutation({
    mutationFn: async () =>
      campaign
        ? unwrap(api().PATCH('/v1/campaigns/{campaignId}', { params: { path: { campaignId: campaign.id } }, body: input() }))
        : unwrap(api().POST('/v1/clubs/{clubId}/campaigns', { params: { path: { clubId } }, body: input() })),
    onSuccess: async (c) => {
      toast.success(m.clubGrow.draftSaved);
      queryClient.setQueryData(apiKey('/v1/campaigns/{campaignId}', { path: { campaignId: c.id } }), c);
      await refresh();
      if (!campaign) router.replace(`${listHref}/${c.id}`);
    },
    onError,
  });
  const after = (message: string) => async (c?: Campaign) => {
    toast.success(message);
    if (c) queryClient.setQueryData(apiKey('/v1/campaigns/{campaignId}', { path: { campaignId: c.id } }), c);
    await refresh();
  };
  const send = useMutation({
    mutationFn: async (when?: string) => {
      // Unsaved edits go out with the send.
      await unwrap(api().PATCH('/v1/campaigns/{campaignId}', { params: { path: { campaignId: campaign!.id } }, body: input() }));
      return unwrap(api().POST('/v1/campaigns/{campaignId}/send', { params: { path: { campaignId: campaign!.id } }, body: when ? { scheduledAt: when } : {} }));
    },
    onSuccess: (c) => after(c.status === 'scheduled' ? m.clubGrow.scheduled : m.clubGrow.sending)(c),
    onError,
  });
  const remove = useMutation({
    mutationFn: () => unwrap(api().DELETE('/v1/campaigns/{campaignId}', { params: { path: { campaignId: campaign!.id } } })),
    onSuccess: async () => {
      await after(m.clubGrow.deleted)();
      router.replace(listHref);
    },
    onError,
  });
  const cancel = useMutation({
    mutationFn: () => unwrap(api().POST('/v1/campaigns/{campaignId}/cancel', { params: { path: { campaignId: campaign!.id } } })),
    onSuccess: (c) => after(m.clubGrow.cancelled)(c),
    onError,
  });
  const busy = save.isPending || send.isPending || remove.isPending || cancel.isPending;

  if (campaign && !editable) {
    return (
      <section className="flex flex-col gap-3 rounded-[var(--hb-radius-l)] border border-border bg-card p-4" data-testid="campaign-readonly">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge domain="campaign" status={campaign.status} />
          <span className="rounded-full bg-muted px-2.5 py-0.5 text-sm">{catalog.campaignTypes[campaign.type]}</span>
          <span className="rounded-full bg-muted px-2.5 py-0.5 text-sm">{catalog.campaignAudiences[campaign.audience]}</span>
        </div>
        <h2 className="text-lg font-semibold" dir="auto">
          {campaign.title}
        </h2>
        <p className="whitespace-pre-line" dir="auto">
          {campaign.body}
        </p>
        <p className="text-sm text-muted-foreground">
          {campaign.sentAt
            ? f(m.admin.sentAt, { time: fmt.date(campaign.sentAt) })
            : campaign.scheduledAt
              ? f(m.admin.scheduledFor, { time: fmt.date(campaign.scheduledAt) })
              : null}
          {campaign.recipientCount != null ? ` · ${f(m.admin.recipients, { n: fmt.number(campaign.recipientCount) })}` : ''}
        </p>
        {campaign.failureReason ? <p className="text-sm text-coral-ink">{f(m.admin.failure, { reason: campaign.failureReason })}</p> : null}
        {campaign.status === 'scheduled' ? (
          <ConfirmButton
            trigger={
              <AlertDialogTrigger asChild>
                <Button variant="secondary" className="self-start" data-testid="campaign-cancel">
                  {m.clubGrow.cancelSchedule}
                </Button>
              </AlertDialogTrigger>
            }
            title={m.clubGrow.cancelTitle}
            body={m.clubGrow.cancelBody}
            confirmLabel={m.clubGrow.cancelSchedule}
            pending={cancel.isPending}
            onConfirm={() => cancel.mutate()}
          />
        ) : (
          <p className="text-sm text-muted-foreground">{m.clubGrow.readOnly}</p>
        )}
      </section>
    );
  }

  const activityList = flattenPages(activities.data?.pages);
  const sessionList = flattenPages(sessions.data?.pages).filter((s) => s.status !== 'cancelled');
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      {campaign ? <StatusBadge domain="campaign" status={campaign.status} /> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="cmp-type">{m.clubGrow.type}</FieldLabel>
          <Select
            value={type}
            onValueChange={(v) => {
              const next = v as Type;
              setType(next);
              if (!audiencesFor(next).includes(audience)) setAudience(audiencesFor(next)[0]!);
            }}
          >
            <SelectTrigger id="cmp-type" className="min-h-10" data-testid="campaign-type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TYPES.map((t) => (
                <SelectItem key={t} value={t}>
                  {catalog.campaignTypes[t]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel htmlFor="cmp-audience">{m.clubGrow.audience}</FieldLabel>
          <Select value={audience} onValueChange={(v) => setAudience(v as Audience)}>
            <SelectTrigger id="cmp-audience" className="min-h-10" data-testid="campaign-audience">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {audiencesFor(type).map((a) => (
                <SelectItem key={a} value={a}>
                  {catalog.campaignAudiences[a]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
      <Field>
        <FieldLabel htmlFor="cmp-title">{m.clubGrow.title}</FieldLabel>
        <Input id="cmp-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} dir="auto" data-testid="campaign-title" />
      </Field>
      <Field>
        <FieldLabel htmlFor="cmp-body">{m.clubGrow.body}</FieldLabel>
        <Textarea id="cmp-body" value={body} onChange={(e) => setBody(e.target.value)} maxLength={500} rows={4} dir="auto" data-testid="campaign-body" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="cmp-activity">{m.clubGrow.linkActivity}</FieldLabel>
          <Select
            value={activityId}
            onValueChange={(v) => {
              setActivityId(v);
              setSessionId(NONE);
            }}
          >
            <SelectTrigger id="cmp-activity" className="min-h-10" data-testid="campaign-activity">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>{m.clubGrow.none}</SelectItem>
              {activityList.map((a) => (
                <SelectItem key={a.id} value={a.id}>
                  {a.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {sessionNeeded ? (
          <Field>
            <FieldLabel htmlFor="cmp-session">{m.clubGrow.session}</FieldLabel>
            <Select value={sessionId} onValueChange={setSessionId} disabled={activityId === NONE}>
              <SelectTrigger id="cmp-session" className="min-h-10" data-testid="campaign-session">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>{m.clubGrow.none}</SelectItem>
                {sessionList.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {fmt.sessionTime(s.startsAt, s.timezone)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        ) : null}
      </div>
      {sessionNeeded && sessionId === NONE ? <p className="text-sm text-muted-foreground">{m.clubGrow.sessionRequired}</p> : null}
      <div className="flex flex-wrap items-end gap-3">
        <Button type="submit" variant={campaign ? 'secondary' : 'default'} disabled={!valid || busy} data-testid="campaign-save">
          {m.clubGrow.saveDraft}
        </Button>
        {campaign ? (
          <>
            <ConfirmButton
              variant="default"
              trigger={
                <AlertDialogTrigger asChild>
                  <Button type="button" disabled={!valid || busy} data-testid="campaign-send">
                    {m.clubGrow.sendNow}
                  </Button>
                </AlertDialogTrigger>
              }
              title={m.clubGrow.sendTitle}
              body={m.clubGrow.sendBody}
              confirmLabel={m.clubGrow.sendNow}
              pending={send.isPending}
              onConfirm={() => send.mutate(undefined)}
            />
            <Field className="w-56">
              <FieldLabel htmlFor="cmp-at">{m.clubGrow.scheduleAt}</FieldLabel>
              <Input id="cmp-at" type="datetime-local" value={scheduleAt} onChange={(e) => setScheduleAt(e.target.value)} data-testid="campaign-schedule-at" />
            </Field>
            <Button type="button" variant="secondary" disabled={!valid || busy || !scheduleAt} onClick={() => send.mutate(new Date(scheduleAt).toISOString())} data-testid="campaign-schedule">
              {m.clubGrow.schedule}
            </Button>
            <ConfirmButton
              trigger={
                <AlertDialogTrigger asChild>
                  <Button type="button" variant="ghost" disabled={busy} data-testid="campaign-delete">
                    {m.clubGrow.deleteDraft}
                  </Button>
                </AlertDialogTrigger>
              }
              title={m.clubGrow.deleteTitle}
              body={m.clubGrow.deleteBody}
              confirmLabel={m.clubGrow.deleteDraft}
              pending={remove.isPending}
              onConfirm={() => remove.mutate()}
            />
          </>
        ) : null}
      </div>
    </form>
  );
}

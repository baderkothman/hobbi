import { apiKey, unwrap, type components } from '@hobbi/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { DateTimeField } from '@/components/date-time-field';
import { QueryState } from '@/components/kit';
import { Button, Card, Notice, Screen, Segmented, StatusBadge, Text, TextField } from '@/components/ui';
import { useMyClub } from '@/features/club';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';

type S = components['schemas'];
type Campaign = S['CampaignView'];
type Type = 'announcement' | 'promotion';
type Audience = 'followers' | 'members' | 'past_participants';

/**
 * C20 on native: write a campaign as a draft; a draft can be edited, sent now, scheduled or deleted,
 * and a scheduled one cancelled (BR-CMP-3). Reminders and session audiences need a session picker
 * and are set up on the web for now. `campaignId` is `new` for a new one.
 */
export default function CampaignScreen() {
  const { campaignId } = useLocalSearchParams<{ campaignId: string }>();
  const isNew = campaignId === 'new';
  const params = { path: { campaignId } };
  const campaign = useQuery({ queryKey: apiKey('/v1/campaigns/{campaignId}', params), queryFn: () => unwrap(api.GET('/v1/campaigns/{campaignId}', { params })), enabled: !isNew });
  return <Screen>{isNew ? <Editor /> : <QueryState query={campaign}>{(c) => <Editor key={`${c.id}-${c.status}`} campaign={c} />}</QueryState>}</Screen>;
}

function Editor({ campaign }: { campaign?: Campaign }) {
  const { m, f, catalog, errorMessage } = useI18n();
  const fmt = useFormat();
  const queryClient = useQueryClient();
  const clubId = useMyClub().club?.id ?? '';
  const simple = !campaign || (campaign.type !== 'activity_reminder' && campaign.audience !== 'session_participants');
  const [type, setType] = useState<Type>(campaign && campaign.type !== 'activity_reminder' ? campaign.type : 'announcement');
  const [audience, setAudience] = useState<Audience>(campaign && campaign.audience !== 'session_participants' ? campaign.audience : 'followers');
  const [title, setTitle] = useState(campaign?.title ?? '');
  const [body, setBody] = useState(campaign?.body ?? '');
  const [at, setAt] = useState(() => new Date(Date.now() + 60 * 60_000));
  const onError = (e: unknown) => Alert.alert(errorMessage(e));
  const refresh = () => queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/campaigns') });
  const input = () => ({ type, audience: type === 'promotion' ? ('followers' as const) : audience, title: title.trim(), body: body.trim() });
  const setCached = (c: Campaign) => queryClient.setQueryData(apiKey('/v1/campaigns/{campaignId}', { path: { campaignId: c.id } }), c);
  const save = useMutation({
    mutationFn: () =>
      campaign
        ? unwrap(api.PATCH('/v1/campaigns/{campaignId}', { params: { path: { campaignId: campaign.id } }, body: input() }))
        : unwrap(api.POST('/v1/clubs/{clubId}/campaigns', { params: { path: { clubId } }, body: input() })),
    onSuccess: async (c) => {
      setCached(c);
      await refresh();
      if (!campaign) router.replace({ pathname: '/club/campaign/[campaignId]', params: { campaignId: c.id } });
    },
    onError,
  });
  const send = useMutation({
    mutationFn: async (when?: Date) => {
      await unwrap(api.PATCH('/v1/campaigns/{campaignId}', { params: { path: { campaignId: campaign!.id } }, body: input() }));
      return unwrap(api.POST('/v1/campaigns/{campaignId}/send', { params: { path: { campaignId: campaign!.id } }, body: when ? { scheduledAt: when.toISOString() } : {} }));
    },
    onSuccess: async (c) => {
      setCached(c);
      await refresh();
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: () => unwrap(api.DELETE('/v1/campaigns/{campaignId}', { params: { path: { campaignId: campaign!.id } } })),
    onSuccess: async () => {
      await refresh();
      router.back();
    },
    onError,
  });
  const cancel = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/campaigns/{campaignId}/cancel', { params: { path: { campaignId: campaign!.id } } })),
    onSuccess: async (c) => {
      setCached(c);
      await refresh();
    },
    onError,
  });
  const confirm = (title: string, body: string | undefined, label: string, run: () => void) =>
    Alert.alert(title, body, [
      { text: m.common.cancel, style: 'cancel' },
      { text: label, style: 'destructive', onPress: run },
    ]);

  if (campaign && campaign.status !== 'draft') {
    return (
      <Card testID="campaign-readonly" style={{ gap: 6 }}>
        <StatusBadge domain="campaign" status={campaign.status} />
        <Text size="l" weight="semibold">
          {campaign.title}
        </Text>
        <Text>{campaign.body}</Text>
        <Text size="s" tone="muted">
          {[campaign.scheduledAt ? fmt.date(campaign.scheduledAt) : null, campaign.recipientCount != null ? f(m.clubManage.recipients, { n: fmt.number(campaign.recipientCount) }) : null].filter(Boolean).join(' · ')}
        </Text>
        {campaign.status === 'scheduled' ? (
          <Button variant="secondary" title={m.clubManage.cancelSchedule} loading={cancel.isPending} onPress={() => confirm(m.clubManage.cancelTitle, undefined, m.clubManage.cancelConfirm, () => cancel.mutate())} testID="campaign-cancel" />
        ) : (
          <Text tone="muted">{m.clubManage.readOnly}</Text>
        )}
      </Card>
    );
  }
  if (!simple) return <Notice text={m.clubManage.sessionNeeded} />;
  const valid = title.trim().length > 0 && body.trim().length > 0;
  const busy = save.isPending || send.isPending || remove.isPending;
  return (
    <>
      {campaign ? <StatusBadge domain="campaign" status={campaign.status} /> : null}
      <Text weight="medium">{m.clubManage.type}</Text>
      <Segmented<Type> label={m.clubManage.type} value={type} options={(['announcement', 'promotion'] as const).map((t) => ({ value: t, label: catalog.campaignTypes[t] }))} onChange={setType} />
      {type === 'announcement' ? (
        <>
          <Text weight="medium">{m.clubManage.audienceLabel}</Text>
          <Segmented<Audience> label={m.clubManage.audienceLabel} value={audience} options={(['followers', 'members', 'past_participants'] as const).map((a) => ({ value: a, label: catalog.campaignAudiences[a] }))} onChange={setAudience} />
        </>
      ) : null}
      <TextField label={m.clubManage.title} value={title} onChangeText={setTitle} maxLength={80} testID="campaign-title" />
      <TextField label={m.clubManage.body} value={body} onChangeText={setBody} maxLength={500} multiline submitBehavior="blurAndSubmit" returnKeyType="done" style={{ minHeight: 100, textAlignVertical: 'top', paddingTop: 12 }} testID="campaign-body" />
      <Button variant={campaign ? 'secondary' : 'primary'} title={m.clubManage.saveDraft} loading={save.isPending} disabled={!valid || busy} onPress={() => save.mutate()} testID="campaign-save" />
      {campaign ? (
        <View style={{ gap: 12 }}>
          <Button title={m.clubManage.sendNow} disabled={!valid || busy} onPress={() => confirm(m.clubManage.sendTitle, m.clubManage.sendBody, m.clubManage.sendConfirm, () => send.mutate(undefined))} testID="campaign-send" />
          <DateTimeField label={m.clubManage.scheduleAt} value={at} onChange={setAt} testID="campaign-schedule-at" />
          <Button variant="secondary" title={m.clubManage.schedule} disabled={!valid || busy} onPress={() => send.mutate(at)} testID="campaign-schedule" />
          <Button variant="ghost" title={m.clubManage.deleteDraft} disabled={busy} onPress={() => confirm(m.clubManage.deleteTitle, undefined, m.clubManage.deleteConfirm, () => remove.mutate())} testID="campaign-delete" />
        </View>
      ) : null}
    </>
  );
}

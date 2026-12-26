import { flattenPages, unwrap } from '@hobbi/api-client';
import { useMutation } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, ScrollView } from 'react-native';
import { Chip } from '@/components/kit';
import { Button, Screen, Text, TextField } from '@/components/ui';
import { useClubActivities, useMyClub } from '@/features/club';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';

/** C13 on native: one message from the club to every approved participant of an activity (BR-MSG-6). */
export default function Broadcast() {
  const { m, f, errorMessage } = useI18n();
  const params = useLocalSearchParams<{ activityId?: string }>();
  const clubId = useMyClub().club?.id;
  const activities = useClubActivities(clubId, 'published');
  const [activityId, setActivityId] = useState(params.activityId ?? '');
  const [body, setBody] = useState('');
  const send = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/activities/{activityId}/broadcasts', { params: { path: { activityId } }, body: { body: body.trim() } })),
    onSuccess: (r) => {
      setBody('');
      Alert.alert(f(m.clubManage.broadcastSent, { n: String(r.recipientCount) }));
    },
    onError: (e) => Alert.alert(errorMessage(e)),
  });
  return (
    <Screen>
      <Text tone="muted">{m.clubManage.broadcastLead}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {flattenPages(activities.data?.pages).map((a) => (
          <Chip key={a.id} label={a.title} active={activityId === a.id} onPress={() => setActivityId(a.id)} testID="broadcast-activity" />
        ))}
      </ScrollView>
      <TextField label={m.clubManage.message} value={body} onChangeText={setBody} maxLength={2000} multiline submitBehavior="blurAndSubmit" returnKeyType="done" style={{ minHeight: 100, textAlignVertical: 'top', paddingTop: 12 }} testID="broadcast-body" />
      <Button title={m.clubManage.sendBroadcast} loading={send.isPending} disabled={!activityId || !body.trim()} onPress={() => send.mutate()} testID="broadcast-send" />
    </Screen>
  );
}

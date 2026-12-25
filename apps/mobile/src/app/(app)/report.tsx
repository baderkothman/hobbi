import { unwrap, type components } from '@hobbi/api-client';
import { useMutation } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { Chip } from '@/components/kit';
import { Button, Screen, Text, TextField } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';

type TargetType = components['schemas']['ReportTargetType'];
type Reason = components['schemas']['ReportReason'];

const TARGETS: TargetType[] = ['user', 'post', 'comment', 'story', 'message', 'club', 'activity', 'review', 'media'];
const REASONS: Reason[] = ['spam', 'harassment', 'hate', 'violence', 'sexual_content', 'scam', 'impersonation', 'other'];

/**
 * E27 on native, a modal over the screen it came from: a reason, details (required for `other`, as
 * the API requires), send. The reporter is never revealed (BR-SAF-4); one open report per target.
 */
export default function Report() {
  const params = useLocalSearchParams<{ targetType: string; targetId: string }>();
  const targetType = TARGETS.find((t) => t === params.targetType) ?? 'user';
  const { m, f, errorMessage } = useI18n();
  const [reason, setReason] = useState<Reason | null>(null);
  const [details, setDetails] = useState('');
  const send = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/reports', { body: { targetType, targetId: params.targetId, reason: reason!, ...(details.trim() ? { details: details.trim() } : {}) } })),
    onSuccess: () => {
      Alert.alert(m.safety.sent);
      router.back();
    },
    onError: (e) => Alert.alert(errorMessage(e)),
  });
  const ready = reason !== null && (reason !== 'other' || details.trim().length > 0);
  return (
    <Screen>
      <Stack.Screen options={{ title: f(m.safety.reportTitle, { target: m.safety.targets[targetType] }) }} />
      <Text tone="muted">{m.safety.reportLead}</Text>
      <Text weight="semibold" accessibilityRole="header">
        {m.safety.reasonLabel}
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }} accessibilityRole="radiogroup">
        {REASONS.map((r) => (
          <Chip key={r} label={m.safety.reasons[r]} active={reason === r} onPress={() => setReason(r)} testID={`report-reason-${r}`} />
        ))}
      </View>
      <TextField
        label={reason === 'other' ? m.safety.details : m.safety.detailsOptional}
        value={details}
        onChangeText={setDetails}
        maxLength={1000}
        multiline
        testID="report-details"
        style={{ minHeight: 96, textAlignVertical: 'top', paddingTop: 12 }}
      />
      <Button title={m.safety.send} disabled={!ready} loading={send.isPending} onPress={() => send.mutate()} testID="report-send" />
    </Screen>
  );
}

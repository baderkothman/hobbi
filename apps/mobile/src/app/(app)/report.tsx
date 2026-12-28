import { unwrap, type components } from '@hobbi/api-client';
import { useMutation } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { Button, Text, TextField } from '@/components/ui';
import { AccountForm, AccountGroup } from '@/features/explorer-account-ui';
import { useTheme } from '@/lib/theme';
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
  const { colors } = useTheme();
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
    <AccountForm actions={(
      <View style={styles.actions}>
        <Button variant="secondary" title={m.common.cancel} disabled={send.isPending} onPress={() => router.back()} style={styles.action} />
        <Button title={m.safety.send} disabled={!ready} loading={send.isPending} onPress={() => send.mutate()} testID="report-send" style={styles.action} />
      </View>
    )}>
      <Stack.Screen options={{ title: f(m.safety.reportTitle, { target: m.safety.targets[targetType] }) }} />
      <Text tone="muted">{m.safety.reportLead}</Text>
      <Text weight="semibold" accessibilityRole="header">
        {m.safety.reasonLabel}
      </Text>
      <AccountGroup>
        <View accessibilityRole="radiogroup" accessibilityLabel={m.safety.reasonLabel}>
          {REASONS.map((r, index) => {
            const checked = reason === r;
            return (
              <Pressable
                key={r}
                accessibilityRole="radio"
                accessibilityState={{ checked }}
                onPress={() => setReason(r)}
                testID={`report-reason-${r}`}
                style={({ pressed }) => [
                  styles.reason,
                  index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
                  { opacity: pressed ? 0.7 : 1 },
                ]}
              >
                <Text style={{ flex: 1 }} weight={checked ? 'semibold' : 'regular'}>{m.safety.reasons[r]}</Text>
                <View aria-hidden style={[styles.radio, { borderColor: checked ? colors.primary : colors.lineStrong }]}>
                  {checked ? <View style={[styles.dot, { backgroundColor: colors.primary }]} /> : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      </AccountGroup>
      <TextField
        label={reason === 'other' ? m.safety.details : m.safety.detailsOptional}
        value={details}
        onChangeText={setDetails}
        maxLength={1000}
        multiline
        testID="report-details"
        style={{ minHeight: 96, textAlignVertical: 'top', paddingTop: 12 }}
      />
    </AccountForm>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  action: { flexGrow: 1 },
  reason: { minHeight: 48, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8, gap: 12 },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 10, height: 10, borderRadius: 5 },
});

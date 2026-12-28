import { unwrap } from '@hobbi/api-client';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, View } from 'react-native';
import { Button, Notice, Screen, Text, TextField } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';

/**
 * A04 on native: asks for a reset link; the answer never reveals whether the email has an account
 * (BR-ACC-6). The link opens the web page (A05), since native universal links are a gap (G-09).
 */
export default function ForgotPassword() {
  const { m, errorMessage } = useI18n();
  const [email, setEmail] = useState('');
  const send = useMutation({ mutationFn: () => unwrap(api.POST('/v1/auth/password/forgot', { body: { email: email.trim() } })) });
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <Screen edges={['bottom']} contentStyle={{ paddingTop: 24 }}>
        <Text size="2xl" weight="semibold" accessibilityRole="header">
          {m.recovery.forgotTitle}
        </Text>
        <Text tone="muted">{m.recovery.forgotLead}</Text>
        {send.isSuccess ? (
          <View testID="forgot-sent">
            <Notice text={m.recovery.sent} />
          </View>
        ) : null}
        {send.error ? <Notice tone="danger" text={errorMessage(send.error)} /> : null}
        <TextField
          label={m.recovery.email}
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
          textContentType="emailAddress"
          ltr
          testID="forgot-email"
        />
        <Button title={m.recovery.send} loading={send.isPending} disabled={!email.includes('@')} onPress={() => send.mutate()} testID="forgot-send" />
      </Screen>
    </KeyboardAvoidingView>
  );
}

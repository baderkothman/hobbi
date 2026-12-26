import { ApiError } from '@hobbi/api-client';
import { LoginRequest } from '@hobbi/validation';
import { useMutation } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { useRef, useState, type ComponentRef } from 'react';
import { KeyboardAvoidingView, Platform, type TextInput } from 'react-native';
import { Button, Notice, Screen, Text, TextField } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { router } from 'expo-router';

type InputRef = ComponentRef<typeof TextInput>;

/** A02 (native): `client: native`, tokens go to the secure store. */
export default function SignIn() {
  const { m, errorMessage } = useI18n();
  const { signIn } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const passwordRef = useRef<InputRef>(null);

  const login = useMutation({
    mutationFn: () => signIn(email.trim(), password),
    onSuccess: () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
    onError: (e) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      if (e instanceof ApiError && e.failure.kind === 'validation') setErrors(e.failure.fields);
    },
  });

  function submit() {
    const next: typeof errors = {};
    if (!email.trim()) next.email = m.signIn.emailRequired;
    else if (!LoginRequest.shape.email.safeParse(email.trim()).success) next.email = m.signIn.emailInvalid;
    if (!password) next.password = m.signIn.passwordRequired;
    setErrors(next);
    if (Object.keys(next).length === 0) login.mutate();
  }

  const formError = login.error && !(login.error instanceof ApiError && login.error.failure.kind === 'validation') ? errorMessage(login.error) : null;

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen edges={['bottom']} contentStyle={{ paddingTop: 96 }}>
        <Text size="2xl" weight="bold" accessibilityRole="header">
          {m.signIn.title}
        </Text>
        {formError ? <Notice tone="danger" text={formError} /> : null}
        <TextField
          testID="sign-in-email"
          label={m.signIn.email}
          value={email}
          onChangeText={setEmail}
          error={errors.email}
          ltr
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          textContentType="emailAddress"
          returnKeyType="next"
          onSubmitEditing={() => passwordRef.current?.focus()}
        />
        <TextField
          ref={passwordRef}
          testID="sign-in-password"
          label={m.signIn.password}
          value={password}
          onChangeText={setPassword}
          error={errors.password}
          secureTextEntry
          autoComplete="current-password"
          textContentType="password"
          returnKeyType="go"
          onSubmitEditing={submit}
        />
        <Button testID="sign-in-submit" title={login.isPending ? m.signIn.submitting : m.signIn.submit} loading={login.isPending} onPress={submit} />
        <Button variant="ghost" title={m.recovery.forgotLink} onPress={() => router.push('/(auth)/forgot-password')} testID="sign-in-forgot" />
      </Screen>
    </KeyboardAvoidingView>
  );
}

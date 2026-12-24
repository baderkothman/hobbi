import { ApiError } from '@hobbi/api-client';
import { DisplayName, LoginRequest, PASSWORD_MIN_LENGTH } from '@hobbi/validation';
import { router } from 'expo-router';
import { useRef, useState, type ComponentRef } from 'react';
import { Pressable, StyleSheet, View, type TextInput } from 'react-native';
import { Button, Notice, Screen, Text, TextField } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';

type AccountType = 'explorer' | 'club';
type Fields = 'displayName' | 'email' | 'password' | 'dateOfBirth';
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** 18 today in UTC, as the API checks (BR-ACC-2). Only for quick feedback; the API decides. */
function isAdult(dob: string): boolean {
  const [y, mo, d] = dob.split('-').map(Number);
  if (!y || !mo || !d) return false;
  const now = new Date();
  return Date.UTC(y + 18, mo - 1, d) <= Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
}

/**
 * A03 on native: explorer or club, name, email, password, date of birth (typed as YYYY-MM-DD so it
 * works with screen readers and keyboards). The date of birth is sent once and kept nowhere: not in
 * storage, logs or navigation params. Signing up signs in; the role's first tab opens.
 */
export default function Register() {
  const { m, errorMessage } = useI18n();
  const { colors } = useTheme();
  const { register } = useSession();
  const [accountType, setAccountType] = useState<AccountType>('explorer');
  const [form, setForm] = useState({ displayName: '', email: '', password: '', dateOfBirth: '' });
  const [errors, setErrors] = useState<Partial<Record<Fields, string>>>({});
  const [formError, setFormError] = useState<{ text: string; taken: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: Fields) => (v: string) => setForm((f) => ({ ...f, [k]: v }));
  // Return moves to the next field and submits from the last one.
  const emailRef = useRef<ComponentRef<typeof TextInput>>(null);
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);
  const dobRef = useRef<ComponentRef<typeof TextInput>>(null);

  async function submit() {
    const e: Partial<Record<Fields, string>> = {};
    if (!DisplayName.safeParse(form.displayName).success) e.displayName = m.register.nameRequired;
    if (!form.email.trim()) e.email = m.register.emailRequired;
    else if (!LoginRequest.shape.email.safeParse(form.email.trim()).success) e.email = m.register.emailInvalid;
    if (form.password.length < PASSWORD_MIN_LENGTH) e.password = m.register.passwordShort;
    if (!DATE.test(form.dateOfBirth)) e.dateOfBirth = m.register.dobRequired;
    else if (!isAdult(form.dateOfBirth)) e.dateOfBirth = m.register.underage;
    setErrors(e);
    setFormError(null);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      await register({ accountType, displayName: form.displayName.trim(), email: form.email.trim(), password: form.password, dateOfBirth: form.dateOfBirth });
      // The session switches the route group; nothing else to do here.
    } catch (error) {
      if (error instanceof ApiError && error.failure.kind === 'validation') setErrors(error.failure.fields as Partial<Record<Fields, string>>);
      else setFormError({ text: errorMessage(error), taken: error instanceof ApiError && error.code === 'EMAIL_TAKEN' });
      setForm((f) => ({ ...f, password: '' }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen edges={['bottom']} contentStyle={{ paddingTop: 124 }}>
      <Text size="2xl" weight="bold" accessibilityRole="header">
        {m.register.title}
      </Text>
      <Text tone="muted">{m.register.lead}</Text>
      {formError ? (
        <View style={{ gap: 8 }} testID="register-error">
          <Notice tone="danger" text={formError.text} />
          {formError.taken ? <Button variant="secondary" title={m.register.signIn} onPress={() => router.replace('/(auth)/sign-in')} /> : null}
        </View>
      ) : null}
      <View accessibilityRole="radiogroup" accessibilityLabel={m.register.accountType} style={{ gap: 8 }}>
        <Text weight="semibold" size="s">
          {m.register.accountType}
        </Text>
        {(['explorer', 'club'] as const).map((t) => {
          const on = accountType === t;
          return (
            <Pressable
              key={t}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              onPress={() => setAccountType(t)}
              testID={`account-${t}`}
              style={[styles.choice, { backgroundColor: colors.surface, borderColor: on ? colors.primary : colors.line, borderWidth: on ? 2 : StyleSheet.hairlineWidth }]}
            >
              <Text weight="semibold">{m.register[t]}</Text>
              <Text size="s" tone="muted">
                {m.register[`${t}Hint`]}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <TextField label={m.register.displayName} value={form.displayName} onChangeText={set('displayName')} maxLength={60} autoComplete="name" error={errors.displayName} testID="register-name" returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => emailRef.current?.focus()} />
      <TextField
        label={m.register.email}
        value={form.email}
        onChangeText={set('email')}
        ltr
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        error={errors.email}
        testID="register-email"
        ref={emailRef}
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => passwordRef.current?.focus()}
      />
      <TextField
        label={m.register.password}
        value={form.password}
        onChangeText={set('password')}
        secureTextEntry
        autoComplete="new-password"
        error={errors.password ?? undefined}
        testID="register-password"
        ref={passwordRef}
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => dobRef.current?.focus()}
      />
      {errors.password ? null : (
        <Text size="s" tone="muted">
          {m.register.passwordHint}
        </Text>
      )}
      <TextField
        label={m.register.dateOfBirth}
        value={form.dateOfBirth}
        onChangeText={set('dateOfBirth')}
        ltr
        placeholder="YYYY-MM-DD"
        keyboardType="numbers-and-punctuation"
        autoComplete="birthdate-full"
        maxLength={10}
        error={errors.dateOfBirth}
        testID="register-dob"
        ref={dobRef}
        returnKeyType="done"
        onSubmitEditing={() => void submit()}
      />
      <Text size="s" tone="muted">
        {m.register.dateOfBirthHint}
      </Text>
      <Button title={busy ? m.register.submitting : m.register.submit} loading={busy} onPress={() => void submit()} testID="register-submit" />
    </Screen>
  );
}

const styles = StyleSheet.create({
  choice: { borderRadius: 16, padding: 14, gap: 2, minHeight: 56 },
});

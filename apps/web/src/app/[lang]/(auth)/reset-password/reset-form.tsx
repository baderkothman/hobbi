'use client';

import { unwrap } from '@hobbi/api-client';
import { useMutation } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

export function ResetForm() {
  const { m, locale, errorMessage } = useI18n();
  const router = useRouter();
  const token = useSearchParams().get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [touched, setTouched] = useState(false);
  const reset = useMutation({
    mutationFn: () => unwrap(api().POST('/v1/auth/password/reset', { body: { token, password } })),
    onSuccess: () => router.replace(`/${locale}/sign-in?reason=password_changed`),
  });
  const problem = password.length < 10 ? m.recovery.tooShort : password !== confirm ? m.recovery.mismatch : null;
  if (token.length < 16) {
    return (
      <div className="flex flex-col gap-4">
        <Alert variant="destructive" role="alert" data-testid="reset-missing">
          <AlertDescription>{m.recovery.missingToken}</AlertDescription>
        </Alert>
        <Link href={`/${locale}/forgot-password`} className="text-center text-sm font-medium underline-offset-4 hover:underline">
          {m.recovery.requestNew}
        </Link>
      </div>
    );
  }
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        setTouched(true);
        if (!problem) reset.mutate();
      }}
    >
      {reset.error ? (
        <Alert variant="destructive" role="alert" data-testid="reset-error">
          <AlertDescription>
            {errorMessage(reset.error)}{' '}
            <Link href={`/${locale}/forgot-password`} className="font-semibold underline">
              {m.recovery.requestNew}
            </Link>
          </AlertDescription>
        </Alert>
      ) : null}
      <Field data-invalid={touched && password.length < 10 ? true : undefined}>
        <FieldLabel htmlFor="reset-password">{m.recovery.newPassword}</FieldLabel>
        <Input id="reset-password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className="h-11" data-testid="reset-password" />
      </Field>
      <Field data-invalid={touched && problem ? true : undefined}>
        <FieldLabel htmlFor="reset-confirm">{m.recovery.confirmPassword}</FieldLabel>
        <Input id="reset-confirm" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className="h-11" data-testid="reset-confirm" />
        {touched && problem ? <FieldError data-testid="reset-problem">{problem}</FieldError> : null}
      </Field>
      <Button type="submit" size="lg" disabled={reset.isPending} data-testid="reset-save">
        {m.recovery.save}
      </Button>
    </form>
  );
}

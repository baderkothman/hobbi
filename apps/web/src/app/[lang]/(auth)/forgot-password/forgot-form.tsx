'use client';

import { unwrap } from '@hobbi/api-client';
import { useMutation } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

export function ForgotForm() {
  const { m, locale, errorMessage } = useI18n();
  const [email, setEmail] = useState('');
  const send = useMutation({ mutationFn: () => unwrap(api().POST('/v1/auth/password/forgot', { body: { email: email.trim() } })) });
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        send.mutate();
      }}
    >
      {send.isSuccess ? (
        <Alert role="status" data-testid="forgot-sent">
          <AlertDescription>{m.recovery.sent}</AlertDescription>
        </Alert>
      ) : null}
      {send.error ? (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{errorMessage(send.error)}</AlertDescription>
        </Alert>
      ) : null}
      <Field>
        <FieldLabel htmlFor="forgot-email">{m.recovery.email}</FieldLabel>
        <Input id="forgot-email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="h-11" data-testid="forgot-email" />
      </Field>
      <Button type="submit" size="lg" disabled={send.isPending || !email.includes('@')} data-testid="forgot-send">
        {m.recovery.send}
      </Button>
      <Link href={`/${locale}/sign-in`} className="text-center text-sm font-medium underline-offset-4 hover:underline">
        {m.recovery.backToSignIn}
      </Link>
    </form>
  );
}

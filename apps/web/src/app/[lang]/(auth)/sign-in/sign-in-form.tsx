'use client';

import { ApiError, unwrap } from '@hobbi/api-client';
import { LoginRequest } from '@hobbi/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { InfoIcon, TriangleAlertIcon } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useId, useState, type FormEvent } from 'react';
import { useSessionState } from '@/components/providers';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { api, meKey } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';
import { safeNext } from '@/lib/session';

type Reason = keyof ReturnType<typeof useI18n>['m']['signIn']['reason'];
const REASONS: Reason[] = ['expired', 'logout', 'revoked', 'password_changed', 'suspended', 'token_expired'];

export function SignInForm() {
  const { m, locale, errorMessage } = useI18n();
  const router = useRouter();
  const params = useSearchParams();
  const queryClient = useQueryClient();
  const { markSignedIn } = useSessionState();
  const id = useId();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});

  const reason = params.get('reason') as Reason | null;
  const notice = reason && REASONS.includes(reason) ? m.signIn.reason[reason] : null;

  const login = useMutation({
    mutationFn: (body: { email: string; password: string }) =>
      unwrap(api().POST('/v1/auth/login', { body: { ...body, client: 'web' } })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: meKey });
      markSignedIn();
      router.replace(safeNext(params.get('next'), locale));
    },
    onError: (error) => {
      if (error instanceof ApiError && error.failure.kind === 'validation') setFieldErrors(error.failure.fields);
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const errors: typeof fieldErrors = {};
    if (!email.trim()) errors.email = m.signIn.emailRequired;
    else if (!LoginRequest.shape.email.safeParse(email.trim()).success) errors.email = m.signIn.emailInvalid;
    if (!password) errors.password = m.signIn.passwordRequired;
    setFieldErrors(errors);
    if (Object.keys(errors).length === 0) login.mutate({ email: email.trim(), password });
  }

  const formError = login.error && !(login.error instanceof ApiError && login.error.failure.kind === 'validation') ? errorMessage(login.error) : null;

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-5" aria-describedby={formError ? `${id}-error` : undefined}>
      {notice && !formError ? (
        <Alert>
          <InfoIcon aria-hidden />
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      ) : null}
      {formError ? (
        <Alert variant="destructive" id={`${id}-error`} role="alert">
          <TriangleAlertIcon aria-hidden />
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      ) : null}
      <FieldGroup>
        <Field data-invalid={fieldErrors.email ? true : undefined}>
          <FieldLabel htmlFor={`${id}-email`}>{m.signIn.email}</FieldLabel>
          <Input
            id={`${id}-email`}
            name="email"
            type="email"
            dir="ltr"
            autoComplete="email"
            inputMode="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={fieldErrors.email ? true : undefined}
            className="h-11 text-start"
          />
          {fieldErrors.email ? <FieldError>{fieldErrors.email}</FieldError> : null}
        </Field>
        <Field data-invalid={fieldErrors.password ? true : undefined}>
          <FieldLabel htmlFor={`${id}-password`}>{m.signIn.password}</FieldLabel>
          <Input
            id={`${id}-password`}
            name="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={fieldErrors.password ? true : undefined}
            className="h-11"
          />
          {fieldErrors.password ? <FieldError>{fieldErrors.password}</FieldError> : null}
          <Link href={`/${locale}/forgot-password`} className="self-end text-sm font-medium underline-offset-4 hover:underline" data-testid="sign-in-forgot">
            {m.recovery.forgotLink}
          </Link>
        </Field>
      </FieldGroup>
      <Button type="submit" size="lg" disabled={login.isPending} className="w-full">
        {login.isPending ? <Spinner data-icon="inline-start" /> : null}
        {login.isPending ? m.signIn.submitting : m.signIn.submit}
      </Button>
      <p className="text-center text-sm">
        {m.register.newHere}{' '}
        <Link
          href={`/${locale}/register${params.get('next') ? `?next=${encodeURIComponent(params.get('next')!)}` : ''}`}
          className="font-semibold text-accent-text underline-offset-4 hover:underline"
          data-testid="sign-in-register"
        >
          {m.register.create}
        </Link>
      </p>
    </form>
  );
}

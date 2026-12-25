'use client';

import { ApiError, unwrap } from '@hobbi/api-client';
import { DisplayName, LoginRequest, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@hobbi/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { TriangleAlertIcon } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useId, useState, type FormEvent } from 'react';
import { cn } from 'cn';
import { useSessionState } from '@/components/providers';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { api, meKey } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';
import { safeNext } from '@/lib/session';

type AccountType = 'explorer' | 'club';
type Fields = 'displayName' | 'email' | 'password' | 'dateOfBirth';

/** True when someone born on `dob` (YYYY-MM-DD) is 18 today in UTC, as the API checks (BR-ACC-2). */
function isAdult(dob: string): boolean {
  const [y, mo, d] = dob.split('-').map(Number);
  if (!y || !mo || !d) return false;
  const now = new Date();
  const eighteenth = Date.UTC(y + 18, mo - 1, d);
  return eighteenth <= Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
}

/**
 * A03. The client checks only for quick feedback; the API decides (18+, unique email). The date of
 * birth is sent once and kept nowhere else: not in the URL, storage or logs. Club accounts see no
 * plans or prices; after registering they go to `/home`, which opens club registration (C01).
 */
export function RegisterForm() {
  const { m, locale, errorMessage } = useI18n();
  const router = useRouter();
  const params = useSearchParams();
  const queryClient = useQueryClient();
  const { markSignedIn } = useSessionState();
  const id = useId();
  const [accountType, setAccountType] = useState<AccountType>(params.get('as') === 'club' ? 'club' : 'explorer');
  const [form, setForm] = useState({ displayName: '', email: '', password: '', dateOfBirth: '' });
  const [errors, setErrors] = useState<Partial<Record<Fields, string>>>({});
  const next = params.get('next');

  const register = useMutation({
    mutationFn: () =>
      unwrap(
        api().POST('/v1/auth/register', {
          body: { accountType, displayName: form.displayName.trim(), email: form.email.trim(), password: form.password, dateOfBirth: form.dateOfBirth, client: 'web' },
        }),
      ),
    onSuccess: async () => {
      setForm((f) => ({ ...f, password: '', dateOfBirth: '' }));
      await queryClient.invalidateQueries({ queryKey: meKey });
      markSignedIn();
      // Explorers choose interests first (A06, skippable); club accounts go on to register a club.
      router.replace(next ? safeNext(next, locale) : accountType === 'explorer' ? `/${locale}/onboarding/interests` : `/${locale}/home`);
    },
    onError: (error) => {
      if (error instanceof ApiError && error.failure.kind === 'validation') setErrors(error.failure.fields as Partial<Record<Fields, string>>);
    },
  });

  const set = (k: Fields) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  function submit(event: FormEvent) {
    event.preventDefault();
    const e: Partial<Record<Fields, string>> = {};
    if (!DisplayName.safeParse(form.displayName).success) e.displayName = m.register.nameRequired;
    if (!form.email.trim()) e.email = m.register.emailRequired;
    else if (!LoginRequest.shape.email.safeParse(form.email.trim()).success) e.email = m.register.emailInvalid;
    if (form.password.length < PASSWORD_MIN_LENGTH) e.password = m.register.passwordShort;
    if (!form.dateOfBirth) e.dateOfBirth = m.register.dobRequired;
    else if (!isAdult(form.dateOfBirth)) e.dateOfBirth = m.register.underage;
    setErrors(e);
    if (Object.keys(e).length === 0) register.mutate();
  }

  const code = register.error instanceof ApiError ? register.error.code : undefined;
  const formError = register.error && !(register.error instanceof ApiError && register.error.failure.kind === 'validation') ? errorMessage(register.error) : null;
  const signInHref = `/${locale}/sign-in${next ? `?next=${encodeURIComponent(next)}` : ''}`;

  const field = (k: Fields, label: string, input: React.ReactNode, hint?: string) => (
    <Field data-invalid={errors[k] ? true : undefined}>
      <FieldLabel htmlFor={`${id}-${k}`}>{label}</FieldLabel>
      {input}
      {errors[k] ? <FieldError>{errors[k]}</FieldError> : hint ? <FieldDescription>{hint}</FieldDescription> : null}
    </Field>
  );

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-5" aria-describedby={formError ? `${id}-error` : undefined}>
      {formError ? (
        <Alert variant="destructive" id={`${id}-error`} role="alert" data-testid="register-error">
          <TriangleAlertIcon aria-hidden />
          <AlertDescription>
            {formError}
            {code === 'EMAIL_TAKEN' ? (
              <>
                {' '}
                <Link href={signInHref} className="font-semibold underline">
                  {m.register.signIn}
                </Link>
              </>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : null}
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">{m.register.accountType}</legend>
        <div className="grid gap-2 sm:grid-cols-2" role="radiogroup">
          {(['explorer', 'club'] as const).map((t) => (
            <label
              key={t}
              className={cn(
                'flex cursor-pointer flex-col gap-0.5 rounded-[var(--hb-radius-m)] border bg-card p-3 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
                accountType === t ? 'border-primary ring-1 ring-primary' : 'border-border',
              )}
            >
              <input type="radio" name="accountType" value={t} checked={accountType === t} onChange={() => setAccountType(t)} className="sr-only" data-testid={`account-${t}`} />
              <span className="font-semibold">{m.register[t]}</span>
              <span className="text-sm text-muted-foreground">{m.register[`${t}Hint`]}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <FieldGroup>
        {field(
          'displayName',
          m.register.displayName,
          <Input id={`${id}-displayName`} autoComplete="name" maxLength={60} value={form.displayName} onChange={set('displayName')} aria-invalid={errors.displayName ? true : undefined} className="h-11" />,
          m.register.displayNameHint,
        )}
        {field(
          'email',
          m.register.email,
          <Input id={`${id}-email`} type="email" dir="ltr" autoComplete="email" inputMode="email" value={form.email} onChange={set('email')} aria-invalid={errors.email ? true : undefined} className="h-11 text-start" />,
        )}
        {field(
          'password',
          m.register.password,
          <Input id={`${id}-password`} type="password" autoComplete="new-password" maxLength={PASSWORD_MAX_LENGTH} value={form.password} onChange={set('password')} aria-invalid={errors.password ? true : undefined} className="h-11" />,
          m.register.passwordHint,
        )}
        {field(
          'dateOfBirth',
          m.register.dateOfBirth,
          <Input id={`${id}-dateOfBirth`} type="date" dir="ltr" autoComplete="bday" value={form.dateOfBirth} onChange={set('dateOfBirth')} aria-invalid={errors.dateOfBirth ? true : undefined} className="h-11 text-start" />,
          m.register.dateOfBirthHint,
        )}
      </FieldGroup>
      <Button type="submit" size="lg" disabled={register.isPending} className="w-full" data-testid="register-submit">
        {register.isPending ? <Spinner data-icon="inline-start" /> : null}
        {register.isPending ? m.register.submitting : m.register.submit}
      </Button>
      <p className="text-center text-sm">
        {m.register.haveAccount}{' '}
        <Link href={signInHref} className="font-semibold text-accent-text underline-offset-4 hover:underline">
          {m.register.signIn}
        </Link>
      </p>
    </form>
  );
}

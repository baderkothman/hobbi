'use client';

import { ApiError, apiKey, unwrap } from '@hobbi/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LaptopIcon, LogOutIcon, SmartphoneIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useId, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { ErrorState } from '@/components/states';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { api, meKey, useMe } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';
import { useSignOut } from '@/lib/session';

const sessionsKey = apiKey('/v1/auth/sessions');

/** E25: sessions, revoke, revoke others, change password, sign out; E28: delete the account. */
export default function SecurityPage() {
  const { m } = useI18n();
  const signOut = useSignOut();
  const me = useMe();
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 p-4 md:p-8">
      <h1 className="text-3xl font-semibold">{m.security.title}</h1>
      <Sessions />
      <ChangePassword />
      <div>
        <Button variant="secondary" onClick={() => signOut.mutate()} disabled={signOut.isPending}>
          <LogOutIcon data-icon="inline-start" className="rtl:-scale-x-100" aria-hidden />
          {m.common.signOut}
        </Button>
      </div>
      {me.data && me.data.accountType !== 'admin' ? <DeleteAccount /> : null}
    </div>
  );
}

/**
 * E28: the current password, a confirmation, then the grace period's restricted session (A09).
 * Refusals (wrong password, `OWNS_CLUBS`, already requested) come back as localized API errors.
 */
function DeleteAccount() {
  const { m, locale, errorMessage } = useI18n();
  const router = useRouter();
  const queryClient = useQueryClient();
  const id = useId();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const request = useMutation({
    mutationFn: () => unwrap(api().POST('/v1/me/deletion', { body: { password } })),
    onSuccess: async () => {
      setPassword('');
      await queryClient.invalidateQueries({ queryKey: meKey });
      router.replace(`/${locale}/account/pending-deletion`);
    },
    onError: (e) => setError(errorMessage(e)),
  });
  return (
    <Card className="border-destructive/40">
      <CardHeader>
        <CardTitle>{m.deleteAccount.title}</CardTitle>
        <CardDescription>{m.deleteAccount.body}</CardDescription>
      </CardHeader>
      <CardContent>
        <Field data-invalid={error ? true : undefined}>
          <FieldLabel htmlFor={`${id}-password`}>{m.deleteAccount.password}</FieldLabel>
          <Input
            id={`${id}-password`}
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => (setPassword(e.target.value), setError(null))}
            aria-invalid={error ? true : undefined}
            className="h-11"
            data-testid="delete-password"
          />
          {error ? <FieldError data-testid="delete-error">{error}</FieldError> : null}
        </Field>
      </CardContent>
      <CardFooter className="mt-4">
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="destructive" disabled={!password || request.isPending} data-testid="delete-account">
              {request.isPending ? <Spinner data-icon="inline-start" /> : null}
              {m.deleteAccount.submit}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent className="surface surface-raised">
            <AlertDialogHeader>
              <AlertDialogTitle>{m.deleteAccount.confirmTitle}</AlertDialogTitle>
              <AlertDialogDescription>{m.deleteAccount.confirmBody}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{m.common.cancel}</AlertDialogCancel>
              <AlertDialogAction className="bg-coral-soft text-coral-ink hover:bg-coral-soft" onClick={() => request.mutate()} data-testid="delete-account-confirm">
                {m.deleteAccount.submit}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </CardFooter>
    </Card>
  );
}

function Sessions() {
  const { m, f, formatRelative, errorMessage } = useI18n();
  const queryClient = useQueryClient();
  const sessions = useQuery({ queryKey: sessionsKey, queryFn: () => unwrap(api().GET('/v1/auth/sessions')) });
  const invalidate = () => queryClient.invalidateQueries({ queryKey: sessionsKey });
  const revoke = useMutation({
    mutationFn: (sessionId: string) => unwrap(api().DELETE('/v1/auth/sessions/{sessionId}', { params: { path: { sessionId } } })),
    onSuccess: () => toast.success(m.security.revoked),
    onError: (e) => toast.error(errorMessage(e)),
    onSettled: invalidate,
  });
  const revokeOthers = useMutation({
    mutationFn: () => unwrap(api().POST('/v1/auth/sessions/revoke-others')),
    onSuccess: () => toast.success(m.security.revokedOthers),
    onError: (e) => toast.error(errorMessage(e)),
    onSettled: invalidate,
  });
  const list = sessions.data?.data ?? [];
  const others = list.filter((s) => !s.current);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{m.security.sessions}</CardTitle>
        <CardDescription>{m.security.sessionsLead}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {sessions.isPending ? (
          <>
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </>
        ) : sessions.isError ? (
          <ErrorState error={sessions.error} onRetry={() => void sessions.refetch()} />
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {list.map((s) => {
              const Icon = s.kind === 'native' ? SmartphoneIcon : LaptopIcon;
              return (
                <li key={s.id} className="flex items-center gap-3 py-3">
                  <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 font-medium">
                      {s.kind === 'native' ? m.security.native : m.security.web}
                      {s.current ? <Badge variant="positive">{m.security.thisDevice}</Badge> : null}
                    </div>
                    <div className="truncate text-sm text-muted-foreground" dir="auto">
                      {f(m.security.lastActive, { time: formatRelative(s.lastActiveAt ?? s.createdAt) })}
                      {s.userAgent ? ` / ${s.userAgent}` : ''}
                    </div>
                  </div>
                  {!s.current ? (
                    <Button variant="ghost" size="sm" onClick={() => revoke.mutate(s.id)} disabled={revoke.isPending && revoke.variables === s.id}>
                      {m.security.revoke}
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
      {others.length > 0 ? (
        <CardFooter>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="destructive">{m.security.revokeOthers}</Button>
            </AlertDialogTrigger>
            <AlertDialogContent className="surface surface-raised">
              <AlertDialogHeader>
                <AlertDialogTitle>{m.security.revokeOthersTitle}</AlertDialogTitle>
                <AlertDialogDescription>{m.security.revokeOthersBody}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{m.common.cancel}</AlertDialogCancel>
                <AlertDialogAction onClick={() => revokeOthers.mutate()}>{m.security.revokeOthers}</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </CardFooter>
      ) : null}
    </Card>
  );
}

function ChangePassword() {
  const { m, errorMessage } = useI18n();
  const queryClient = useQueryClient();
  const id = useId();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [errors, setErrors] = useState<{ currentPassword?: string; newPassword?: string }>({});
  const change = useMutation({
    mutationFn: () => unwrap(api().POST('/v1/auth/password/change', { body: { currentPassword: current, newPassword: next } })),
    onSuccess: () => {
      setCurrent('');
      setNext('');
      toast.success(m.security.passwordChanged);
      void queryClient.invalidateQueries({ queryKey: sessionsKey });
    },
    onError: (e) => {
      if (e instanceof ApiError && e.failure.kind === 'validation') setErrors(e.failure.fields);
      else if (e instanceof ApiError && e.code === 'INVALID_CREDENTIALS') setErrors({ currentPassword: errorMessage(e) });
      else toast.error(errorMessage(e));
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const e: typeof errors = {};
    if (!current) e.currentPassword = m.signIn.passwordRequired;
    if (next.length < 10) e.newPassword = m.security.passwordTooShort;
    setErrors(e);
    if (Object.keys(e).length === 0) change.mutate();
  }

  return (
    <Card>
      <form noValidate onSubmit={submit}>
        <CardHeader>
          <CardTitle>{m.security.changePassword}</CardTitle>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field data-invalid={errors.currentPassword ? true : undefined}>
              <FieldLabel htmlFor={`${id}-current`}>{m.security.currentPassword}</FieldLabel>
              <Input
                id={`${id}-current`}
                type="password"
                autoComplete="current-password"
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
                aria-invalid={errors.currentPassword ? true : undefined}
                className="h-11"
              />
              {errors.currentPassword ? <FieldError>{errors.currentPassword}</FieldError> : null}
            </Field>
            <Field data-invalid={errors.newPassword ? true : undefined}>
              <FieldLabel htmlFor={`${id}-new`}>{m.security.newPassword}</FieldLabel>
              <Input
                id={`${id}-new`}
                type="password"
                autoComplete="new-password"
                value={next}
                onChange={(e) => setNext(e.target.value)}
                aria-invalid={errors.newPassword ? true : undefined}
                className="h-11"
              />
              {errors.newPassword ? <FieldError>{errors.newPassword}</FieldError> : <FieldDescription>{m.security.newPasswordHint}</FieldDescription>}
            </Field>
          </FieldGroup>
        </CardContent>
        <CardFooter className="mt-4">
          <Button type="submit" disabled={change.isPending}>
            {change.isPending ? <Spinner data-icon="inline-start" /> : null}
            {change.isPending ? m.common.saving : m.security.changePassword}
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}

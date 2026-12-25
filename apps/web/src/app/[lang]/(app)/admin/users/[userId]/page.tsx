'use client';

import { apiKey, unwrap } from '@hobbi/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { toast } from 'sonner';
import { ConfirmButton, Page, PageHeader, QueryView, useFormat } from '@/components/kit';
import { StatusBadge } from '@/components/status-badge';
import { AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Fact, Section } from '@/features/admin/ui';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

/**
 * AD03: one account, its club roles, and suspension (BR-ACC-7) or restoration. Both need a reason
 * of at least 3 characters, which the person receives by email and the audit log keeps.
 */
export default function AdminUser() {
  const { userId } = useParams<{ userId: string }>();
  const { m, f, locale, catalog, errorMessage } = useI18n();
  const fmt = useFormat();
  const queryClient = useQueryClient();
  const params = { path: { userId } };
  const key = apiKey('/v1/admin/users/{userId}', params);
  const user = useQuery({ queryKey: key, queryFn: () => unwrap(api().GET('/v1/admin/users/{userId}', { params })) });
  const onSuccess = (message: string) => async (data: unknown) => {
    queryClient.setQueryData(key, data);
    toast.success(message);
    await queryClient.invalidateQueries({ queryKey: apiKey('/v1/admin/users') });
  };
  const onError = (e: unknown) => toast.error(errorMessage(e));
  const suspend = useMutation({
    mutationFn: (reason: string) => unwrap(api().POST('/v1/admin/users/{userId}/suspend', { params, body: { reason } })),
    onSuccess: onSuccess(m.admin.userSuspended),
    onError,
  });
  const restore = useMutation({
    mutationFn: (reason: string) => unwrap(api().POST('/v1/admin/users/{userId}/restore', { params, body: { reason } })),
    onSuccess: onSuccess(m.admin.userRestored),
    onError,
  });

  return (
    <Page>
      <QueryView query={user}>
        {(u) => (
          <>
            <PageHeader
              title={<bdi>{u.displayName}</bdi>}
              lead={`${catalog.accountType[u.accountType]} · ${f(m.admin.joined, { time: fmt.date(u.createdAt, { dateStyle: 'medium' }) })}`}
              backHref={`/${locale}/admin/users`}
              actions={<StatusBadge domain="account" status={u.status} />}
            />
            <Section title={m.admin.profile} testId="admin-user-profile">
              <dl className="grid gap-3 sm:grid-cols-2">
                <Fact label={m.admin.email}>
                  <bdi>{u.email}</bdi>
                </Fact>
                <Fact label={m.admin.username}>{u.username ? <bdi>@{u.username}</bdi> : null}</Fact>
                <Fact label={m.admin.phone}>{u.phone ? <bdi dir="ltr">{u.phone}</bdi> : null}</Fact>
                <Fact label={m.admin.city}>{u.city}</Fact>
                <Fact label={m.admin.birthDate}>{u.dateOfBirth ? fmt.date(`${u.dateOfBirth}T00:00:00Z`, { dateStyle: 'medium', timeZone: 'UTC' }) : null}</Fact>
                <Fact label={m.admin.bookings}>{fmt.number(u.bookingCount)}</Fact>
                <Fact label={m.admin.openReports}>{fmt.number(u.openReportsAgainst)}</Fact>
              </dl>
              {u.bio ? <Fact label={m.admin.bio}>{u.bio}</Fact> : null}
              {u.suspendedAt ? <p className="text-sm text-muted-foreground">{f(m.admin.suspendedOn, { time: fmt.date(u.suspendedAt) })}</p> : null}
              {u.deletionRequestedAt ? <p className="text-sm text-muted-foreground">{f(m.admin.deletionRequested, { time: fmt.date(u.deletionRequestedAt) })}</p> : null}
            </Section>
            {u.staffOf.length > 0 ? (
              <Section title={m.admin.staffOf}>
                <ul className="flex flex-col gap-1">
                  {u.staffOf.map((s) => (
                    <li key={s.clubId} className="flex items-center gap-2">
                      <Link href={`/${locale}/admin/clubs/${s.clubId}`} className="font-medium underline-offset-4 hover:underline">
                        <bdi>{s.name}</bdi>
                      </Link>
                      <span className="text-sm text-muted-foreground">{m.admin.roles[s.role]}</span>
                    </li>
                  ))}
                </ul>
              </Section>
            ) : null}
            <Link href={`/${locale}/admin/audit-logs?targetId=${u.id}`} className="self-start text-sm font-medium underline-offset-4 hover:underline" data-testid="admin-user-audit">
              {m.admin.viewAudit}
            </Link>
            {u.accountType === 'admin' ? (
              <p className="text-sm text-muted-foreground">{m.admin.adminSelf}</p>
            ) : u.status === 'suspended' ? (
              <ConfirmButton
                variant="default"
                trigger={
                  <AlertDialogTrigger asChild>
                    <Button className="self-start" data-testid="admin-user-restore">
                      {m.admin.restore}
                    </Button>
                  </AlertDialogTrigger>
                }
                title={m.admin.restoreUserTitle}
                body={m.admin.restoreUserBody}
                confirmLabel={m.admin.restore}
                reasonLabel={m.admin.reasonLabel}
                reasonMinLength={3}
                pending={restore.isPending}
                onConfirm={(reason) => restore.mutate(reason)}
              />
            ) : u.status === 'active' || u.status === 'pending_deletion' ? (
              <ConfirmButton
                trigger={
                  <AlertDialogTrigger asChild>
                    <Button variant="destructive" className="self-start" data-testid="admin-user-suspend">
                      {m.admin.suspend}
                    </Button>
                  </AlertDialogTrigger>
                }
                title={m.admin.suspendUserTitle}
                body={m.admin.suspendUserBody}
                confirmLabel={m.admin.suspend}
                reasonLabel={m.admin.reasonLabel}
                reasonMinLength={3}
                pending={suspend.isPending}
                onConfirm={(reason) => suspend.mutate(reason)}
              />
            ) : null}
          </>
        )}
      </QueryView>
    </Page>
  );
}

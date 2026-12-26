import { apiKey, unwrap, type components } from '@hobbi/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { Chip, QueryState } from '@/components/kit';
import { Button, Card, Screen, Text, TextField } from '@/components/ui';
import { useMyClub } from '@/features/club';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';

type Permission = components['schemas']['ClubPermission'];
const PERMISSIONS: Permission[] = ['club.profile', 'activities.manage', 'bookings.manage', 'community.moderate', 'messaging', 'campaigns.manage', 'analytics.view', 'exports.download'];

function Permissions({ value, onChange, prefix }: { value: Permission[]; onChange: (v: Permission[]) => void; prefix: string }) {
  const { catalog } = useI18n();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {PERMISSIONS.map((p) => (
        <Chip key={p} label={catalog.permissions[p]} active={value.includes(p)} onPress={() => onChange(value.includes(p) ? value.filter((x) => x !== p) : [...value, p])} testID={`${prefix}-${p}`} />
      ))}
    </View>
  );
}

/** C24 on native (owner): managers and their permissions, removal, invitations by email and revoking them. */
export default function Team() {
  const { m, f, catalog, errorMessage } = useI18n();
  const queryClient = useQueryClient();
  const clubId = useMyClub().club?.id ?? '';
  const params = { path: { clubId } };
  const managers = useQuery({ queryKey: apiKey('/v1/clubs/{clubId}/managers', params), queryFn: () => unwrap(api.GET('/v1/clubs/{clubId}/managers', { params })), enabled: !!clubId });
  const invitations = useQuery({ queryKey: apiKey('/v1/clubs/{clubId}/manager-invitations', params), queryFn: () => unwrap(api.GET('/v1/clubs/{clubId}/manager-invitations', { params })), enabled: !!clubId });
  const onError = (e: unknown) => Alert.alert(errorMessage(e));
  const refresh = () => Promise.all([queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/managers') }), queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/manager-invitations') })]);
  const remove = useMutation({ mutationFn: (userId: string) => unwrap(api.DELETE('/v1/clubs/{clubId}/managers/{userId}', { params: { path: { clubId, userId } } })), onSuccess: refresh, onError });
  const revoke = useMutation({ mutationFn: (invitationId: string) => unwrap(api.DELETE('/v1/clubs/{clubId}/manager-invitations/{invitationId}', { params: { path: { clubId, invitationId } } })), onSuccess: refresh, onError });
  const [email, setEmail] = useState('');
  const [perms, setPerms] = useState<Permission[]>(['bookings.manage', 'messaging']);
  const invite = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/clubs/{clubId}/manager-invitations', { params, body: { email: email.trim(), permissions: perms } })),
    onSuccess: async () => {
      setEmail('');
      Alert.alert(m.clubManage.invited);
      await refresh();
    },
    onError,
  });
  return (
    <Screen>
      <Text tone="muted">{m.clubManage.teamLead}</Text>
      <QueryState query={managers}>
        {(list) => (
          <>
            {list.data.map((p) => (
              <Card key={p.userId} testID="team-member" style={{ gap: 8 }}>
                <Text weight="semibold">{`${p.displayName} · ${p.role === 'owner' ? m.clubManage.owner : m.clubManage.manager}`}</Text>
                {p.role === 'manager' ? <ManagerPermissions clubId={clubId} userId={p.userId} initial={p.permissions} /> : null}
                {p.role === 'manager' ? (
                  <Button
                    variant="ghost"
                    title={m.clubManage.remove}
                    testID="team-remove"
                    onPress={() =>
                      Alert.alert(f(m.clubManage.removeTitle, { name: p.displayName }), m.clubManage.removeBody, [
                        { text: m.common.cancel, style: 'cancel' },
                        { text: m.clubManage.remove, style: 'destructive', onPress: () => remove.mutate(p.userId) },
                      ])
                    }
                  />
                ) : null}
              </Card>
            ))}
          </>
        )}
      </QueryState>
      <Card style={{ gap: 8 }}>
        <Text weight="semibold" size="l" accessibilityRole="header">
          {m.clubManage.invite}
        </Text>
        <TextField label={m.clubManage.inviteEmail} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" ltr testID="team-invite-email" />
        <Permissions value={perms} onChange={setPerms} prefix="invite-permission" />
        <Button title={m.clubManage.sendInvite} loading={invite.isPending} disabled={!email.includes('@') || perms.length === 0} onPress={() => invite.mutate()} testID="team-invite-send" />
      </Card>
      <Text weight="semibold" size="l" accessibilityRole="header">
        {m.clubManage.invitations}
      </Text>
      <QueryState query={invitations}>
        {(list) => (
          <>
            {list.data.map((inv) => (
              <Card key={inv.id} testID="team-invitation" style={{ gap: 6 }}>
                <Text weight="medium">{inv.email}</Text>
                <Text size="s" tone="muted" testID="team-invitation-status">
                  {m.clubManage.invitationStatus[inv.status]}
                </Text>
                <Text size="s" tone="muted">
                  {inv.permissions.map((p) => catalog.permissions[p]).join(' · ')}
                </Text>
                {inv.status === 'pending' ? (
                  <Button
                    variant="ghost"
                    title={m.clubManage.revoke}
                    testID="team-revoke"
                    onPress={() =>
                      Alert.alert(m.clubManage.revokeTitle, undefined, [
                        { text: m.common.cancel, style: 'cancel' },
                        { text: m.clubManage.revokeConfirm, style: 'destructive', onPress: () => revoke.mutate(inv.id) },
                      ])
                    }
                  />
                ) : null}
              </Card>
            ))}
          </>
        )}
      </QueryState>
    </Screen>
  );
}

function ManagerPermissions({ clubId, userId, initial }: { clubId: string; userId: string; initial: Permission[] }) {
  const { m, errorMessage } = useI18n();
  const queryClient = useQueryClient();
  const [value, setValue] = useState(initial);
  const changed = value.length !== initial.length || value.some((p) => !initial.includes(p));
  const save = useMutation({
    mutationFn: () => unwrap(api.PATCH('/v1/clubs/{clubId}/managers/{userId}', { params: { path: { clubId, userId } }, body: { permissions: value } })),
    onSuccess: (list) => queryClient.setQueryData(apiKey('/v1/clubs/{clubId}/managers', { path: { clubId } }), list),
    onError: (e) => Alert.alert(errorMessage(e)),
  });
  return (
    <>
      <Permissions value={value} onChange={setValue} prefix="manager-permission" />
      {changed ? <Button title={m.clubManage.savePermissions} loading={save.isPending} disabled={value.length === 0} onPress={() => save.mutate()} testID="team-permissions-save" /> : null}
    </>
  );
}

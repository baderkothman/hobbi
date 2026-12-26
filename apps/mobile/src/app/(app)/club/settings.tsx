import { apiKey, unwrap, type components } from '@hobbi/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert } from 'react-native';
import { QueryState } from '@/components/kit';
import { Card, Screen, Segmented, Text } from '@/components/ui';
import { useMyClub } from '@/features/club';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';

type Mode = components['schemas']['MembershipMode'];

/** C26 on native: the community's membership mode, saved on change. */
export default function ClubSettings() {
  const { m, errorMessage } = useI18n();
  const queryClient = useQueryClient();
  const clubId = useMyClub().club?.id ?? '';
  const params = { path: { clubId } };
  const key = apiKey('/v1/clubs/{clubId}/settings', params);
  const settings = useQuery({ queryKey: key, queryFn: () => unwrap(api.GET('/v1/clubs/{clubId}/settings', { params })), enabled: !!clubId });
  const update = useMutation({
    mutationFn: (membershipMode: Mode) => unwrap(api.PATCH('/v1/clubs/{clubId}/settings', { params, body: { membershipMode } })),
    onSuccess: (s) => queryClient.setQueryData(key, s),
    onError: (e) => Alert.alert(errorMessage(e)),
  });
  return (
    <Screen>
      <QueryState query={settings}>
        {(s) => (
          <Card>
            <Text weight="semibold" size="l" accessibilityRole="header">
              {m.clubManage.membershipMode}
            </Text>
            <Segmented<Mode>
              label={m.clubManage.membershipMode}
              value={s.membershipMode}
              options={[
                { value: 'open', label: m.clubManage.open },
                { value: 'approval', label: m.clubManage.approval },
              ]}
              onChange={(v) => update.mutate(v)}
            />
            <Text tone="muted" testID="club-mode-body">
              {s.membershipMode === 'open' ? m.clubManage.openBody : m.clubManage.approvalBody}
            </Text>
          </Card>
        )}
      </QueryState>
    </Screen>
  );
}

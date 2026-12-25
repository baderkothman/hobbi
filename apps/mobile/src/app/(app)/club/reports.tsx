import { apiKey, flattenPages, nextCursor, unwrap, type components } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, View } from 'react-native';
import { Chip, Empty, LoadMore } from '@/components/kit';
import { Button, Card, Notice, Screen, Text } from '@/components/ui';
import { useMyClub } from '@/features/club';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';

type Report = components['schemas']['ClubReportView'];
const STATUSES = ['open', 'escalated', 'dismissed', 'actioned'] as const;
const HIDEABLE = new Set<Report['targetType']>(['post', 'comment', 'story']);

/**
 * C16 on native: reports about the community's posts and comments (Q-40), oldest first. Hide,
 * dismiss or escalate, each confirmed first; an escalated report stays visible, read-only. The
 * reporter is never part of this view (BR-SAF-4).
 */
export default function ClubReports() {
  const { m, f, errorMessage } = useI18n();
  const fmt = useFormat();
  const queryClient = useQueryClient();
  const clubId = useMyClub().club?.id;
  const [status, setStatus] = useState<(typeof STATUSES)[number]>('open');
  const params = { path: { clubId: clubId ?? '' } };
  const reports = useInfiniteQuery({
    queryKey: apiKey('/v1/clubs/{clubId}/reports', { ...params, query: { status } }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/clubs/{clubId}/reports', { params: { ...params, query: { status, cursor: pageParam, limit: 50 } } })),
    getNextPageParam: nextCursor,
    enabled: !!clubId,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/reports') });
  const onError = (e: unknown) => Alert.alert(errorMessage(e));
  const resolve = useMutation({
    mutationFn: ({ reportId, action }: { reportId: string; action: 'hide' | 'dismiss' }) => unwrap(api.POST('/v1/reports/{reportId}/resolve', { params: { path: { reportId } }, body: { action } })),
    onSuccess: refresh,
    onError,
  });
  const escalate = useMutation({
    mutationFn: (reportId: string) => unwrap(api.POST('/v1/reports/{reportId}/escalate', { params: { path: { reportId } }, body: {} })),
    onSuccess: refresh,
    onError,
  });
  const confirm = (title: string, body: string, label: string, run: () => void, destructive = false) =>
    Alert.alert(title, body, [
      { text: m.common.cancel, style: 'cancel' },
      { text: label, style: destructive ? 'destructive' : 'default', onPress: run },
    ]);
  const list = flattenPages(reports.data?.pages);

  return (
    <Screen>
      <Text tone="muted">{m.safety.clubReportsLead}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {STATUSES.map((s) => (
          <Chip key={s} label={m.safety.statuses[s]} active={status === s} onPress={() => setStatus(s)} testID={`club-reports-${s}`} />
        ))}
      </View>
      {reports.isPending ? (
        <ActivityIndicator accessibilityLabel={m.common.loading} />
      ) : reports.isError ? (
        <>
          <Notice tone="danger" text={errorMessage(reports.error)} />
          <Button variant="secondary" title={m.common.retry} onPress={() => void reports.refetch()} />
        </>
      ) : list.length === 0 ? (
        <Empty title={m.safety.clubReportsEmpty} body={m.safety.clubReportsEmptyBody} />
      ) : (
        list.map((r) => (
          <Card key={r.id} testID="club-report" style={{ gap: 8 }}>
            <Text weight="semibold">{f(m.safety.reportedTarget, { target: m.safety.targets[r.targetType] })}</Text>
            <Text size="s" tone="muted">
              {`${m.safety.reasons[r.reason]} · ${f(m.safety.reportedAt, { time: fmt.date(r.createdAt) })}`}
            </Text>
            {r.details ? <Text testID="club-report-details">{r.details}</Text> : null}
            {r.resolutionNote ? <Text size="s" tone="muted">{f(m.safety.resolution, { note: r.resolutionNote })}</Text> : null}
            {r.targetType === 'post' ? (
              <Button variant="ghost" title={m.safety.viewContent} onPress={() => router.push({ pathname: '/post/[postId]', params: { postId: r.targetId } })} testID="club-report-content" />
            ) : null}
            {r.status === 'escalated' ? <Notice text={m.safety.escalatedReadOnly} /> : null}
            {r.status === 'open' ? (
              <View style={{ gap: 8 }}>
                {HIDEABLE.has(r.targetType) ? (
                  <Button
                    variant="destructive"
                    title={m.safety.hide}
                    disabled={resolve.isPending}
                    onPress={() => confirm(m.safety.hideTitle, m.safety.hideBody, m.safety.hideConfirm, () => resolve.mutate({ reportId: r.id, action: 'hide' }), true)}
                    testID="club-report-hide"
                  />
                ) : null}
                <View style={{ gap: 8 }}>
                  <Button
                    variant="secondary"
                    title={m.safety.dismiss}
                    disabled={resolve.isPending}
                    onPress={() => confirm(m.safety.dismissTitle, m.safety.dismissBody, m.safety.dismiss, () => resolve.mutate({ reportId: r.id, action: 'dismiss' }))}
                    testID="club-report-dismiss"
                  />
                  <Button
                    variant="secondary"
                    title={m.safety.escalate}
                    disabled={escalate.isPending}
                    onPress={() => confirm(m.safety.escalateTitle, m.safety.escalateBody, m.safety.escalateConfirm, () => escalate.mutate(r.id))}
                    testID="club-report-escalate"
                  />
                </View>
              </View>
            ) : null}
          </Card>
        ))
      )}
      <LoadMore query={reports} />
    </Screen>
  );
}

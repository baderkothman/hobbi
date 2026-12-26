import { apiKey, unwrap } from '@hobbi/api-client';
import { useQuery } from '@tanstack/react-query';
import { View } from 'react-native';
import { Card, Text } from '@/components/ui';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';

/**
 * E08 on native: the club's announcements for this session (G-10 interim: from the latest 100
 * notifications whose `data.sessionId` matches, since there is no list endpoint).
 */
export function SessionAnnouncements({ sessionId }: { sessionId: string }) {
  const { m } = useI18n();
  const fmt = useFormat();
  const notes = useQuery({ queryKey: apiKey('/v1/notifications', { query: { limit: 100 } }), queryFn: () => unwrap(api.GET('/v1/notifications', { params: { query: { limit: 100 } } })) });
  const list = (notes.data?.data ?? []).filter((n) => n.type === 'announcement' && n.data?.sessionId === sessionId);
  if (list.length === 0) return null;
  return (
    <View style={{ gap: 8 }} testID="session-announcements">
      <Text size="l" weight="semibold" accessibilityRole="header">
        {m.booking.announcements}
      </Text>
      {list.map((n) => (
        <Card key={n.id} style={{ gap: 2 }} testID="session-announcement">
          <Text>{n.body}</Text>
          <Text size="xs" tone="muted">
            {fmt.date(n.createdAt)}
          </Text>
        </Card>
      ))}
    </View>
  );
}

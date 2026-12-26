import { Directory, File, Paths } from 'expo-file-system';
import { useState } from 'react';
import { Alert, Platform, Share } from 'react-native';
import { Button, Screen, Text } from '@/components/ui';
import { useMyClub } from '@/features/club';
import { apiBaseUrl } from '@/lib/env';
import { useI18n } from '@/lib/i18n';
import { api, getAccessToken } from '@/lib/session';

type Kind = 'bookings' | 'participants' | 'followers';
const DOCUMENTS = 'content://com.android.externalstorage.documents/document/primary%3ADocuments';
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

/**
 * C23 on native, without an extra dependency: on iOS the CSV file goes through the share sheet
 * (React Native's Share); on Android the person picks a folder and the file is saved there
 * (expo-file-system's directory picker). Bookings and participants cover the last 30 days.
 */
export default function Exports() {
  const { m, catalog, errorMessage } = useI18n();
  const clubId = useMyClub().club?.id ?? '';
  const [busy, setBusy] = useState<Kind | null>(null);
  async function share(kind: Kind) {
    setBusy(kind);
    try {
      // A cheap call first: the client refreshes an expired access token (single-flight) before the raw fetch.
      await api.GET('/v1/me');
      const qs = kind === 'followers' ? '' : `?from=${day(-29)}&to=${day(0)}`;
      const res = await fetch(`${apiBaseUrl()}/v1/clubs/${clubId}/exports/${kind}.csv${qs}`, { headers: { authorization: `Bearer ${getAccessToken() ?? ''}` } });
      if (!res.ok) {
        const problem = (await res.json().catch(() => null)) as { code?: keyof typeof catalog.errors } | null;
        throw new Error(problem?.code ? catalog.errors[problem.code] : String(res.status));
      }
      const csv = await res.text();
      if (Platform.OS === 'ios') {
        const file = new File(Paths.cache, `hobbi-${kind}-${day(0)}.csv`);
        file.create({ overwrite: true });
        file.write(csv);
        await Share.share({ url: file.uri });
      } else {
        // Android: the person picks a folder (Storage Access Framework) and the file is saved there.
        // Opens in Documents: Android refuses the storage root ("Can't use this folder").
        const folder = await Directory.pickDirectoryAsync(DOCUMENTS).catch(() => null);
        if (!folder) return;
        const file = folder.createFile(`hobbi-${kind}-${day(0)}.csv`, 'text/csv');
        file.write(csv);
        Alert.alert(m.clubManage.exportSaved, file.name);
      }
    } catch (e) {
      Alert.alert(e instanceof Error && e.message ? e.message : errorMessage(e));
    } finally {
      setBusy(null);
    }
  }
  return (
    <Screen>
      <Text tone="muted">{m.clubManage.exportsLead}</Text>
      <Button variant="secondary" title={m.clubManage.exportBookings} loading={busy === 'bookings'} disabled={!!busy} onPress={() => void share('bookings')} testID="export-bookings" />
      <Button variant="secondary" title={m.clubManage.exportParticipants} loading={busy === 'participants'} disabled={!!busy} onPress={() => void share('participants')} testID="export-participants" />
      <Button variant="secondary" title={m.clubManage.exportFollowers} loading={busy === 'followers'} disabled={!!busy} onPress={() => void share('followers')} testID="export-followers" />
    </Screen>
  );
}

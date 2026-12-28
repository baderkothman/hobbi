import { apiKey, unwrap } from '@hobbi/api-client';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'expo-router';
import { useState } from 'react';
import { I18nManager, Pressable, Switch, View } from 'react-native';
import { ArchArt, Button, Card, Notice, Screen, Segmented, Text } from '@/components/ui';
import { useSelectedClubId } from '@/features/club-picker';
import { useI18n } from '@/lib/i18n';
import { useRealtime } from '@/lib/realtime';
import { api, useMe, useSession } from '@/lib/session';
import { useTheme, type ThemePreference } from '@/lib/theme';

/**
 * E24 Settings: a tab for club accounts, and inside Profile for explorers (5 tabs at most, so iOS adds
 * no "More" tab). Club accounts also see their club, or the
 * no-club state.
 */
export function SettingsScreen() {
  const { m, locale, setLocale, rtl } = useI18n();
  const theme = useTheme();
  const me = useMe();
  const { signOut } = useSession();
  const realtime = useRealtime();
  const [restart, setRestart] = useState(false);
  const isClub = me.data?.accountType === 'club';
  const clubs = useQuery({ queryKey: apiKey('/v1/me/clubs'), queryFn: () => unwrap(api.GET('/v1/me/clubs')), enabled: isClub });
  const selectedId = useSelectedClubId().data;
  const club = clubs.data?.data.find((c) => c.id === selectedId) ?? clubs.data?.data[0];

  return (
    <Screen>
      {isClub ? (
        clubs.data && clubs.data.data.length > 0 ? (
          <Card>
            <Text weight="semibold">{club?.name}</Text>
          </Card>
        ) : clubs.isSuccess ? (
          <Card style={{ alignItems: 'center' }}>
            <ArchArt />
            <Text weight="semibold" size="l" testID="no-club-title">
              {m.states.noClubTitle}
            </Text>
            <Text tone="muted" style={{ textAlign: 'center' }}>
              {m.states.noClubBody}
            </Text>
          </Card>
        ) : null
      ) : null}

      <Card>
        <Text weight="semibold" size="l" accessibilityRole="header">
          {m.settings.language}
        </Text>
        <Text tone="muted" size="s">
          {m.settings.languageHint}
        </Text>
        <Segmented
          label={m.settings.language}
          value={locale}
          options={[
            { value: 'en', label: 'English' },
            { value: 'ar', label: 'العربية' },
          ]}
          onChange={async (next) => {
            const applied = await setLocale(next);
            setRestart(!applied);
          }}
        />
        {restart || rtl !== I18nManager.isRTL ? <Notice text={m.settings.restartNeeded} /> : null}
      </Card>

      <Card>
        <Text weight="semibold" size="l" accessibilityRole="header">
          {m.settings.appearance}
        </Text>
        <Segmented<ThemePreference>
          label={m.settings.appearance}
          value={theme.preference}
          options={[
            { value: 'light', label: m.settings.light },
            { value: 'dark', label: m.settings.dark },
            { value: 'system', label: m.settings.system },
          ]}
          onChange={theme.setPreference}
        />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text weight="medium">{m.settings.transparency}</Text>
            <Text tone="muted" size="s">
              {m.settings.transparencyHint}
            </Text>
          </View>
          <Switch
            testID="reduce-transparency"
            accessibilityLabel={m.settings.transparency}
            value={theme.reduceTransparency}
            onValueChange={(on) => theme.setMaterialPreference(on ? 'opaque' : 'glass')}
            trackColor={{ true: theme.colors.primary, false: theme.colors.lineStrong }}
          />
        </View>
      </Card>

      <Link href="/(app)/security" asChild>
        <Pressable accessibilityRole="link" style={{ minHeight: 52, justifyContent: 'center' }}>
          <Text tone="accent" weight="semibold">
            {m.settings.securityLink}
          </Text>
        </Pressable>
      </Link>
      <Link href="/(app)/blocked" asChild>
        <Pressable accessibilityRole="link" style={{ minHeight: 52, justifyContent: 'center' }} testID="settings-blocked">
          <Text tone="accent" weight="semibold">
            {m.safety.blockedTitle}
          </Text>
        </Pressable>
      </Link>
      {__DEV__ ? (
        <Link href="/dev/gallery" asChild>
          <Pressable accessibilityRole="link" style={{ minHeight: 44, justifyContent: 'center' }}>
            <Text tone="accent">{m.settings.gallery}</Text>
          </Pressable>
        </Link>
      ) : null}
      {__DEV__ ? (
        <Text tone="muted" size="s" testID="realtime-status">
          {`${m.settings.realtime}: ${realtime.connected ? m.settings.connected : m.settings.disconnected}`}
        </Text>
      ) : null}
      <Button testID="sign-out" variant="secondary" title={m.common.signOut} onPress={() => void signOut()} />
    </Screen>
  );
}

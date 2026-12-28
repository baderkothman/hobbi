import { apiKey, unwrap } from '@hobbi/api-client';
import { useQuery } from '@tanstack/react-query';
import { Link, type Href } from 'expo-router';
import { useState } from 'react';
import { I18nManager, Pressable, StyleSheet, Switch, View } from 'react-native';
import { ArchArt, Button, Card, Notice, Screen, Segmented, Text } from '@/components/ui';
import { AccountGroup, accountContent } from '@/features/explorer-account-ui';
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
    <Screen contentStyle={isClub ? undefined : accountContent}>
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

      {!isClub ? <Text size="l" weight="semibold" accessibilityRole="header">{m.explore.preferences}</Text> : null}
      <Card style={isClub ? undefined : styles.preference}>
        <Text weight="semibold" size={isClub ? 'l' : 'm'} accessibilityRole="header">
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

      <Card style={isClub ? undefined : styles.preference}>
        <Text weight="semibold" size={isClub ? 'l' : 'm'} accessibilityRole="header">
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
        {isClub ? <Transparency /> : null}
      </Card>

      {isClub ? (
        <>
          <Link href="/(app)/security" asChild>
            <Pressable accessibilityRole="link" style={styles.clubLink}>
              <Text tone="accent" weight="semibold">{m.settings.securityLink}</Text>
            </Pressable>
          </Link>
          <Link href="/(app)/blocked" asChild>
            <Pressable accessibilityRole="link" style={styles.clubLink} testID="settings-blocked">
              <Text tone="accent" weight="semibold">{m.safety.blockedTitle}</Text>
            </Pressable>
          </Link>
        </>
      ) : (
        <>
          <AccountGroup>
            <SettingsLink href="/interests" label={m.explore.interests} />
          </AccountGroup>
          <Text size="l" weight="semibold" accessibilityRole="header">{m.explore.privacy}</Text>
          <AccountGroup>
            <Transparency grouped />
            <SettingsLink href="/(app)/blocked" label={m.safety.blockedTitle} testID="settings-blocked" />
          </AccountGroup>
          <Text size="l" weight="semibold" accessibilityRole="header">{m.explore.account}</Text>
          <AccountGroup>
            <SettingsLink href="/(app)/security" label={m.settings.securityLink} />
          </AccountGroup>
        </>
      )}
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

function Transparency({ grouped = false }: { grouped?: boolean }) {
  const { m } = useI18n();
  const theme = useTheme();
  return (
    <View style={[styles.switchRow, grouped && [styles.row, { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.line }]]}>
      <View style={styles.detail}>
        <Text weight="medium">{m.settings.transparency}</Text>
        <Text tone="muted" size="s">{m.settings.transparencyHint}</Text>
      </View>
      <Switch
        testID="reduce-transparency"
        accessibilityLabel={m.settings.transparency}
        value={theme.reduceTransparency}
        onValueChange={(on) => theme.setMaterialPreference(on ? 'opaque' : 'glass')}
        trackColor={{ true: theme.colors.primary, false: theme.colors.lineStrong }}
      />
    </View>
  );
}

function SettingsLink({ href, label, testID }: { href: Href; label: string; testID?: string }) {
  const { rtl } = useI18n();
  return (
    <Link href={href} asChild>
      <Pressable accessibilityRole="link" testID={testID} style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}>
        <Text weight="semibold" style={styles.detail}>{label}</Text>
        <Text tone="muted" aria-hidden>{rtl ? '‹' : '›'}</Text>
      </Pressable>
    </Link>
  );
}

const styles = StyleSheet.create({
  preference: { borderRadius: 12, elevation: 0, shadowOpacity: 0 },
  row: { minHeight: 48, flexDirection: 'row', alignItems: 'center', padding: 12, gap: 12 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  detail: { flex: 1, gap: 2 },
  clubLink: { minHeight: 52, justifyContent: 'center' },
});

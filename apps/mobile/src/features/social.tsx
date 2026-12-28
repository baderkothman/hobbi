import type { components } from '@hobbi/api-client';
import { Image } from 'expo-image';
import { router, type Href } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useI18n } from '@/lib/i18n';
import { Text } from '@/components/ui';
import { useTheme } from '@/lib/theme';

type Person = components['schemas']['PersonSummary'];

const iconPaths = {
  search: 'M16 16l4 4M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Z',
  compose: 'M13 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M11 15l1-4 7.5-7.5a2 2 0 0 1 2.8 2.8L14 14l-3 1Z',
  comment: 'M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l1.7-3A8.5 8.5 0 1 1 21 11.5Z',
  close: 'M6 6l12 12M18 6 6 18',
  next: 'm9 5 7 7-7 7',
  previous: 'm15 5-7 7 7 7',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  play: 'm8 5 12 7-12 7Z',
  pause: 'M9 5v14M15 5v14',
} as const;

export function SocialIcon({ name, color, size = 20 }: { name: keyof typeof iconPaths; color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <Path d={iconPaths[name]} stroke={color} fill="none" strokeWidth={name === 'more' ? 3 : 1.8} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function SocialAction({ icon, label, onPress, testID, inverted = false }: {
  icon: keyof typeof iconPaths; label: string; onPress: () => void; testID?: string; inverted?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => ({
        width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
        backgroundColor: inverted ? 'rgba(24,24,27,0.72)' : colors.surface, opacity: pressed ? 0.7 : 1,
      })}
    >
      <SocialIcon name={icon} color={inverted ? '#fff' : colors.accentText} />
    </Pressable>
  );
}


/** A round avatar, or the name's initial when there is no photo (or it is not visible yet). */
export function Avatar({ name, url, size = 44 }: { name: string; url?: string | null; size?: number }) {
  const { colors } = useTheme();
  return url ? (
    <Image source={{ uri: url }} style={{ width: size, height: size, borderRadius: size / 2 }} contentFit="cover" accessibilityIgnoresInvertColors />
  ) : (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.tealSoft, alignItems: 'center', justifyContent: 'center' }}>
      <Text weight="semibold" size={size > 56 ? 'xl' : 'm'}>
        {name.slice(0, 1).toUpperCase()}
      </Text>
    </View>
  );
}

/** A person in a list (search, connections), opening E16. */
export function PersonRow({ person, testID }: { person: Person; testID?: string }) {
  const { colors } = useTheme();
  const { rtl } = useI18n();
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => router.push({ pathname: '/person/[userId]', params: { userId: person.id } })}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 68, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line, opacity: pressed ? 0.7 : 1 })}
      testID={testID}
    >
      <Avatar name={person.displayName} url={person.avatar?.url} />
      <View style={{ flex: 1 }}>
        <Text weight="semibold">{person.displayName}</Text>
        {person.username ? (
          <Text size="s" tone="muted">
            {`@${person.username}`}
          </Text>
        ) : null}
      </View>
      <SocialIcon name={rtl ? 'previous' : 'next'} color={colors.muted} size={16} />
    </Pressable>
  );
}

/** A full-width row that opens another screen. */
export function LinkRow({ label, href, testID }: { label: string; href: Href; testID?: string }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => router.push(href)}
      style={({ pressed }) => ({ minHeight: 52, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.line, opacity: pressed ? 0.7 : 1 })}
      testID={testID}
    >
      <Text weight="semibold" tone="accent" style={{ flex: 1 }}>
        {label}
      </Text>
      <Text tone="muted" aria-hidden>
        ›
      </Text>
    </Pressable>
  );
}

import type { components } from '@hobbi/api-client';
import { Image } from 'expo-image';
import { router, type Href } from 'expo-router';
import { Pressable, View } from 'react-native';
import { Text } from '@/components/ui';
import { useTheme } from '@/lib/theme';

type Person = components['schemas']['PersonSummary'];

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
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => router.push({ pathname: '/person/[userId]', params: { userId: person.id } })}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.line, opacity: pressed ? 0.7 : 1 })}
      testID={testID}
    >
      <Avatar name={person.displayName} url={person.avatar?.url} />
      <View style={{ flex: 1 }}>
        <Text weight="medium">{person.displayName}</Text>
        {person.username ? (
          <Text size="s" tone="muted">
            {`@${person.username}`}
          </Text>
        ) : null}
      </View>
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

import { router, type Href } from 'expo-router';
import { Children, Fragment, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Card, Screen, Text } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { useTheme } from '@/lib/theme';

export const accountContent = { paddingHorizontal: 20, gap: 16 };

/** Bordered sections that keep actions and related data on the same surface. */
export function AccountGroup({ children, testID }: { children: ReactNode; testID?: string }) {
  return <Card testID={testID} style={styles.group}>{children}</Card>;
}

/** A titled group of rows separated by hairlines (Stitch M10 / E24 grouped lists). */
export function LinkGroup({ title, children, testID }: { title?: string; children: ReactNode; testID?: string }) {
  const { colors } = useTheme();
  const rows = Children.toArray(children);
  return (
    <View style={{ gap: 8 }} testID={testID}>
      {title ? (
        <Text size="s" weight="semibold" tone="muted" accessibilityRole="header">
          {title}
        </Text>
      ) : null}
      <AccountGroup>
        {rows.map((row, i) => (
          <Fragment key={i}>
            {i > 0 ? <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.line, marginStart: 16 }} /> : null}
            {row}
          </Fragment>
        ))}
      </AccountGroup>
    </View>
  );
}

/** A full-width row with a chevron that opens another screen. */
export function LinkRow({ href, label, value, testID }: { href: Href; label: string; value?: string; testID?: string }) {
  const { rtl } = useI18n();
  return (
    <Pressable accessibilityRole="link" testID={testID} onPress={() => router.push(href)} style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}>
      <Text weight="medium" style={{ flex: 1 }}>
        {label}
      </Text>
      {value ? <Text tone="muted">{value}</Text> : null}
      <Text tone="muted" aria-hidden>
        {rtl ? '‹' : '›'}
      </Text>
    </Pressable>
  );
}

/** Places a form's action at the bottom of its safe area while its fields scroll. */
export function AccountForm({ children, actions }: { children: ReactNode; actions: ReactNode }) {
  const { colors } = useTheme();
  return (
    <Screen scroll={false} contentStyle={styles.frame}>
      <KeyboardAvoidingView style={styles.frame} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={styles.fields}
        >
          {children}
        </ScrollView>
        <View style={[styles.actions, { borderTopColor: colors.line, backgroundColor: colors.surface }]}>{actions}</View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  group: { borderRadius: 12, gap: 0, padding: 0, elevation: 0, shadowOpacity: 0 },
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 12 },
  frame: { flex: 1, padding: 0, gap: 0 },
  fields: { ...accountContent, paddingVertical: 16 },
  actions: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 20, paddingVertical: 12, gap: 8 },
});

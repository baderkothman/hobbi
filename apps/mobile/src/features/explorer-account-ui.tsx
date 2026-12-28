import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Card, Screen } from '@/components/ui';
import { useTheme } from '@/lib/theme';

export const accountContent = { paddingHorizontal: 20, gap: 16 };

/** Bordered sections that keep actions and related data on the same surface. */
export function AccountGroup({ children, testID }: { children: ReactNode; testID?: string }) {
  return <Card testID={testID} style={styles.group}>{children}</Card>;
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
  frame: { flex: 1, padding: 0, gap: 0 },
  fields: { ...accountContent, paddingVertical: 16 },
  actions: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 20, paddingVertical: 12, gap: 8 },
});

import { contrastRatio, themes } from '@hobbi/design-tokens';
import { StyleSheet, View } from 'react-native';
import { Button, LogoMark, Screen, StatusBadge, Text } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { shadowStyle, useTheme } from '@/lib/theme';

/** X03 (native, development builds only): solid surfaces and controls in the current theme (FD-15). */
export default function Gallery() {
  const { m, f } = useI18n();
  const { colors, scheme } = useTheme();
  const ratio = contrastRatio(themes[scheme].ink, themes[scheme].surface);
  const surface = { backgroundColor: colors.surface, borderColor: colors.line, borderWidth: StyleSheet.hairlineWidth };
  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <LogoMark />
        <Text size="xl" weight="bold">
          {m.gallery.title}
        </Text>
      </View>
      <Text tone="muted" testID="surface-contrast">
        {f(m.gallery.contrast, { ratio: ratio.toFixed(2) })}
      </Text>
      <View style={{ gap: 12 }}>
        <View style={[surface, { borderRadius: 24, paddingHorizontal: 16, paddingVertical: 12 }]}>
          <Text>{m.gallery.search}</Text>
        </View>
        <View style={[surface, { borderRadius: 20, padding: 14, gap: 2 }]}>
          <Text weight="semibold">{m.gallery.sampleTitle}</Text>
          <Text size="s">{m.gallery.sampleClub}</Text>
          <Text size="s">{m.gallery.sampleMeta}</Text>
        </View>
        <View style={[surface, shadowStyle(scheme, 3), { borderRadius: 20, padding: 12, flexDirection: 'row', flexWrap: 'wrap', gap: 6 }]}>
          <StatusBadge domain="booking" status="pending" />
          <StatusBadge domain="booking" status="approved" />
          <StatusBadge domain="booking" status="rejected" />
          <StatusBadge domain="booking" status="cancelled" />
        </View>
      </View>
      <Button title={m.gallery.primary} />
      <Button variant="secondary" title={m.gallery.secondary} />
      <Button variant="destructive" title={m.gallery.destructive} />
    </Screen>
  );
}

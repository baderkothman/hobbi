import { contrastRatio, composite, materials, themes } from '@hobbi/design-tokens';
import { StyleSheet, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { Glass, GlassBackdrop, useGlassImplementation } from '@/components/glass';
import { Button, LogoMark, Screen, StatusBadge, Text } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { useTheme } from '@/lib/theme';

/** X03 (native, development builds only): glass and controls on a busy backdrop, in the current theme. */
export default function Gallery() {
  const { m, f } = useI18n();
  const { colors, scheme } = useTheme();
  const impl = useGlassImplementation('chrome');
  const worst = Math.min(
    ...(['chrome', 'regular', 'chromeDense'] as const).flatMap((k) => ['#000000', '#FFFFFF'].map((bg) => contrastRatio(themes[scheme].ink, composite(materials[scheme][k].fill, bg)))),
  );
  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <LogoMark />
        <Text size="xl" weight="bold">
          {m.gallery.title}
        </Text>
      </View>
      <Text tone="muted" testID="glass-implementation">
        {f(m.gallery.platform, { material: impl })} / {worst.toFixed(2)}:1
      </Text>
      <View style={styles.swatch}>
        <GlassBackdrop style={StyleSheet.absoluteFill}>
          <Svg width="100%" height="100%" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice">
            <Rect width="400" height="300" fill={colors.surface2} />
            <Path d="M40 340V110a70 70 0 0 1 140 0v230" fill="none" stroke="#6E2A78" strokeWidth={48} strokeLinecap="round" />
            <Path d="M240 340V160a50 50 0 0 1 100 0v180" fill="none" stroke="#06594F" strokeWidth={38} strokeLinecap="round" />
            <Rect y="250" width="400" height="16" fill="#000" />
            <Rect y="266" width="400" height="16" fill="#fff" />
          </Svg>
        </GlassBackdrop>
        <View style={{ padding: 14, gap: 12 }}>
          <Glass material="chrome" style={{ borderRadius: 24, paddingHorizontal: 16, paddingVertical: 12 }}>
            <Text>{m.gallery.search}</Text>
          </Glass>
          <Glass material="regular" style={{ borderRadius: 20, padding: 14, gap: 2 }}>
            <Text weight="semibold">{m.gallery.sampleTitle}</Text>
            <Text size="s">{m.gallery.sampleClub}</Text>
            <Text size="s">{m.gallery.sampleMeta}</Text>
          </Glass>
          <Glass material="thick" style={{ borderRadius: 20, padding: 12, flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            <StatusBadge domain="booking" status="pending" />
            <StatusBadge domain="booking" status="approved" />
            <StatusBadge domain="booking" status="rejected" />
            <StatusBadge domain="booking" status="cancelled" />
          </Glass>
        </View>
      </View>
      <Button title={m.gallery.primary} />
      <Button variant="secondary" title={m.gallery.secondary} />
      <Button variant="destructive" title={m.gallery.destructive} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  swatch: { borderRadius: 24, overflow: 'hidden', minHeight: 300 },
});

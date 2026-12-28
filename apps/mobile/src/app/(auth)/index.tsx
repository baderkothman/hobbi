import { router } from 'expo-router';
import { I18nManager, StyleSheet, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { Button, LogoMark, Notice, Screen, Text } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';

/** A01 Welcome: brand, language and sign-in. Registration arrives with Phase 4 (A03). */
export default function Welcome() {
  const { m, locale, setLocale, rtl } = useI18n();
  const { colors } = useTheme();
  const { endReason } = useSession();
  return (
    <Screen scroll={false} edges={['top', 'bottom']} contentStyle={{ justifyContent: 'flex-end' }}>
      <Svg style={StyleSheet.absoluteFill} viewBox="0 0 400 800" preserveAspectRatio="xMidYMid slice" accessibilityElementsHidden>
        <Path d="M40 900V260a90 90 0 0 1 180 0v640" fill="none" stroke={colors.tealSoft} strokeWidth={80} strokeLinecap="round" />
        <Path d="M250 900V420a60 60 0 0 1 120 0v480" fill="none" stroke={colors.yellowSoft} strokeWidth={56} strokeLinecap="round" />
        <Circle cx={250} cy={150} r={26} fill={colors.coral} opacity={0.85} />
      </Svg>
      <View style={[styles.panel, { backgroundColor: colors.surface, borderColor: colors.line }]}>
        <LogoMark size={56} />
        <Text size="3xl" weight="bold" accessibilityRole="header">
          {m.common.appName}
        </Text>
        <Text size="l">{m.welcome.lead}</Text>
        {rtl !== I18nManager.isRTL ? <Notice text={m.settings.restartNeeded} /> : null}
        {endReason === 'expired' ? <Notice text={m.signIn.expired} /> : endReason === 'signedOut' ? <Notice text={m.signIn.signedOut} /> : endReason === 'suspended' ? <View testID="signed-out-suspended"><Notice text={m.signIn.suspended} /></View> : null}
        <View style={{ gap: 10, marginTop: 8 }}>
          <Button testID="welcome-sign-in" title={m.welcome.signIn} onPress={() => router.push('/(auth)/sign-in')} />
          <Button testID="welcome-register" variant="secondary" title={m.register.create} onPress={() => router.push('/(auth)/register')} />
          <Button variant="ghost" title={m.welcome.language} onPress={() => void setLocale(locale === 'ar' ? 'en' : 'ar')} />
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  panel: { borderRadius: 28, borderWidth: StyleSheet.hairlineWidth, padding: 20, gap: 10 },
});

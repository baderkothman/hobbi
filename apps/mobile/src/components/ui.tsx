import { statusTone, toneColors, type StatusTone } from '@hobbi/design-tokens';
import type { Catalog } from '@hobbi/i18n';
import * as Haptics from 'expo-haptics';
import { SymbolView } from 'expo-symbols';
import { forwardRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text as RNText,
  TextInput,
  View,
  type PressableProps,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { useI18n } from '@/lib/i18n';
import { useTheme } from '@/lib/theme';

type Weight = 'regular' | 'medium' | 'semibold' | 'bold';
const LATIN: Record<Weight, string> = { regular: 'Inter_400Regular', medium: 'Inter_500Medium', semibold: 'Inter_600SemiBold', bold: 'Inter_700Bold' };
const ARABIC: Record<Weight, string> = {
  regular: 'NotoSansArabic_400Regular',
  medium: 'NotoSansArabic_500Medium',
  semibold: 'NotoSansArabic_600SemiBold',
  bold: 'NotoSansArabic_700Bold',
};
const SIZE = { xs: 12, s: 13, m: 15, l: 17, xl: 20, '2xl': 26, '3xl': 34 } as const;
/** Titles (FD-16): Schibsted Grotesk for Latin script at xl and above. Arabic keeps Noto Sans Arabic. */
const HEADING: Partial<Record<Weight, string>> = { semibold: 'SchibstedGrotesk_600SemiBold', bold: 'SchibstedGrotesk_700Bold' };

/**
 * Text with the brand fonts: Inter for English, Noto Sans Arabic for Arabic (Arabic line height is
 * taller), sizes from the supplied scale, and Dynamic Type left on. `tone` picks a semantic colour.
 */
export function Text({
  size = 'm',
  weight = 'regular',
  tone = 'ink',
  style,
  ...props
}: TextProps & { size?: keyof typeof SIZE; weight?: Weight; tone?: 'ink' | 'muted' | 'accent' | 'danger' | 'onPrimary' }) {
  const { colors } = useTheme();
  const { locale } = useI18n();
  const color = { ink: colors.ink, muted: colors.muted, accent: colors.accentText, danger: colors.coralInk, onPrimary: colors.onPrimary }[tone];
  // Type scale (FD-16): 16 body, 28 page titles.
  const fontSize = size === '2xl' ? 28 : size === 'm' ? 16 : SIZE[size];
  const heading = locale !== 'ar' && (size === 'xl' || size === '2xl' || size === '3xl') ? HEADING[weight] : undefined;
  return (
    <RNText
      {...props}
      maxFontSizeMultiplier={2}
      style={[
        {
          color,
          fontSize,
          fontFamily: heading ?? (locale === 'ar' ? ARABIC : LATIN)[weight],
          letterSpacing: heading ? -0.2 : undefined,
          lineHeight: Math.round(fontSize * (locale === 'ar' ? 1.6 : size === '2xl' || size === '3xl' ? 1.2 : 1.45)),
          writingDirection: locale === 'ar' ? 'rtl' : 'ltr',
          textAlign: 'auto',
        },
        style,
      ]}
    />
  );
}

/** A screen with the page background, safe areas and the Stitch 20 pt side inset. */
export function Screen({ children, scroll = true, edges = ['bottom'], contentStyle }: { children: ReactNode; scroll?: boolean; edges?: Edge[]; contentStyle?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  const padding = 20;
  const body = scroll ? (
    <ScrollView contentInsetAdjustmentBehavior="automatic" automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={[{ padding, gap: 16 }, contentStyle]}>
      {children}
    </ScrollView>
  ) : (
    <View style={[{ flex: 1, padding, gap: 16 }, contentStyle]}>{children}</View>
  );
  return (
    <SafeAreaView edges={edges} style={{ flex: 1, backgroundColor: colors.bg }}>
      {body}
    </SafeAreaView>
  );
}

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'destructive';

/** 48 pt tall (≥ 44 pt target, UX law 1). One primary per screen. No haptics on plain taps. */
export function Button({
  title,
  variant = 'primary',
  loading,
  disabled,
  style,
  ...props
}: Omit<PressableProps, 'children' | 'style'> & { title: string; variant?: ButtonVariant; loading?: boolean; style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  const bg = { primary: colors.primary, secondary: colors.surface, ghost: 'transparent', destructive: colors.coralSoft }[variant];
  const fg = { primary: colors.onPrimary, secondary: colors.ink, ghost: colors.accentText, destructive: colors.coralInk }[variant];
  const isDisabled = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!isDisabled, busy: !!loading }}
      disabled={isDisabled}
      {...props}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg, opacity: isDisabled ? 0.5 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] },
        variant === 'secondary' && { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.lineStrong },
        { borderRadius: 10 },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={fg} /> : null}
      <RNTextButton color={fg} title={title} />
    </Pressable>
  );
}
function RNTextButton({ title, color }: { title: string; color: string }) {
  return (
    <Text weight="semibold" style={{ color }}>
      {title}
    </Text>
  );
}

/** A labelled field with an inline error. Email, phone and codes are forced left-to-right. */
export const TextField = forwardRef<ComponentRef<typeof TextInput>, TextInputProps & { label: string; error?: string; ltr?: boolean; hideLabel?: boolean }>(function TextField(
  { label, error, ltr, hideLabel, style, onFocus, onBlur, secureTextEntry, ...props },
  ref,
) {
  const { colors } = useTheme();
  const { locale, m } = useI18n();
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      {hideLabel ? null : <Text weight="semibold" size="s">{label}</Text>}
      <View>
      <TextInput
        ref={ref}
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          onBlur?.(e);
        }}
        {...props}
        secureTextEntry={secureTextEntry && !revealed}
        style={[
          styles.input,
          secureTextEntry ? { paddingEnd: 48 } : null,
          {
            color: colors.ink,
            backgroundColor: colors.surface,
            borderColor: error ? colors.coralInk : focused ? colors.focus : colors.lineStrong,
            borderWidth: focused || error ? 2 : 1,
            writingDirection: ltr ? 'ltr' : locale === 'ar' ? 'rtl' : 'ltr',
            textAlign: ltr && locale === 'ar' ? 'right' : undefined,
            fontFamily: (locale === 'ar' && !ltr ? ARABIC : LATIN).regular,
          } as TextStyle,
          style,
        ]}
      />
      {secureTextEntry ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={revealed ? m.ui.hidePassword : m.ui.showPassword}
          onPress={() => setRevealed((r) => !r)}
          hitSlop={4}
          style={[styles.reveal, { end: 0 }]}
        >
          <SymbolView name={revealed ? { ios: 'eye.slash', android: 'visibility_off' } : { ios: 'eye', android: 'visibility' }} tintColor={colors.muted} size={20} />
        </Pressable>
      ) : null}
      </View>
      {error ? (
        <Text size="s" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </View>
  );
});

/** A section card: solid surface, hairline border, 14 pt radius, no shadow (FD-16). */
export function Card({ children, style, testID }: { children: ReactNode; style?: StyleProp<ViewStyle>; testID?: string }) {
  const { colors } = useTheme();
  return (
    <View testID={testID} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 14, borderWidth: 1 }, style]}>
      {children}
    </View>
  );
}

/** A segmented choice (2–5 options). */
export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  const { colors } = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={[styles.segmented, { backgroundColor: colors.greySoft, alignSelf: 'stretch', borderRadius: 12, flexWrap: 'wrap' }]}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            hitSlop={{ top: 2, bottom: 2 }}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            onPress={() => {
              if (!on) void Haptics.selectionAsync();
              onChange(o.value);
            }}
            style={[
              styles.segment,
              { flexGrow: 1, minHeight: 44, borderRadius: 9, paddingHorizontal: 10 },
              on && { backgroundColor: colors.primary },
            ]}
          >
            <Text weight={on ? 'semibold' : 'medium'} tone={on ? 'onPrimary' : 'muted'} size="s">
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

type Domain = keyof Omit<Catalog['status'], 'attended'>;

/** The one badge per status (UX law 11); colour plus label, never colour alone. */
export function StatusBadge<D extends Domain>({ domain, status }: { domain: D; status: keyof Catalog['status'][D] & string }) {
  const { colors } = useTheme();
  const { catalog } = useI18n();
  const tone: StatusTone = (statusTone as Record<string, StatusTone>)[status] ?? 'neutral';
  const { bg, fg } = toneColors[tone];
  const label = (catalog.status[domain] as Record<string, string>)[status] ?? status;
  const icon = { waiting: '◷', positive: '✓', negative: '✕', neutral: '–', outline: '⚑', info: '◔' }[tone];
  return (
    <View
      accessibilityRole="text"
      style={[styles.badge, { backgroundColor: bg === 'transparent' ? 'transparent' : colors[bg], borderColor: colors[fg], borderWidth: bg === 'transparent' ? 1.5 : 0 }]}
    >
      <Text size="xs" weight="semibold" style={{ color: colors[fg] }}>
        {`${icon} ${label}`}
      </Text>
    </View>
  );
}

/** "Attended" comes from attendance data, not a booking status (FD-12). */
export function AttendedBadge() {
  const { colors } = useTheme();
  const { catalog } = useI18n();
  return (
    <View accessibilityRole="text" style={[styles.badge, { backgroundColor: 'transparent', borderColor: colors.ink, borderWidth: 1.5 }]}>
      <Text size="xs" weight="semibold">{`✓ ${catalog.status.attended}`}</Text>
    </View>
  );
}

/** The supplied Hobbi mark (never recoloured or mirrored). */
export function LogoMark({ size = 40 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 120 120" accessibilityLabel="hobbi">
      <Rect width="120" height="120" rx="30" fill="#006B62" />
      <Path d="M41 30V90M41 67a19.5 19.5 0 0 1 39 0V90" fill="none" stroke="#FFFFFF" strokeWidth="15" strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx="81.5" cy="31" r="8.5" fill="#FFC857" />
    </Svg>
  );
}

/** The brand arch as an empty-state illustration. */
export function ArchArt({ size = 80 }: { size?: number }) {
  const { colors } = useTheme();
  return (
    <Svg width={size} height={size} viewBox="0 0 120 120" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Rect width="120" height="120" rx="30" fill={colors.tealSoft} />
      <Path d="M41 30V90M41 67a19.5 19.5 0 0 1 39 0V90" fill="none" stroke={colors.accentText} strokeOpacity={0.55} strokeWidth="12" strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx="81.5" cy="31" r="8" fill={colors.yellow} />
    </Svg>
  );
}

/** An inline message: tinted fill, hairline border and an icon, so the tone never relies on colour alone. */
export function Notice({ text, tone = 'info' }: { text: string; tone?: 'info' | 'danger' }) {
  const { colors } = useTheme();
  const danger = tone === 'danger';
  const ink = danger ? colors.coralInk : colors.accentTextStrong;
  return (
    <View
      accessibilityRole="alert"
      style={[styles.notice, { backgroundColor: danger ? colors.coralSoft : colors.tealSoft, borderColor: danger ? colors.coral : colors.teal100 }]}
    >
      <SymbolView
        name={danger ? { ios: 'exclamationmark.circle', android: 'error' } : { ios: 'info.circle', android: 'info' }}
        tintColor={ink}
        size={20}
        accessibilityElementsHidden
        importantForAccessibility="no"
      />
      <Text size="s" style={{ color: danger ? colors.coralInk : colors.ink, flex: 1 }}>
        {text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  button: { minHeight: 48, borderRadius: 999, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  input: { minHeight: 48, borderRadius: 10, paddingHorizontal: 14, fontSize: 16 },
  card: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, padding: 16, gap: 12 },
  segmented: { flexDirection: 'row', borderRadius: 999, padding: 3, gap: 2, alignSelf: 'flex-start' },
  segment: { minHeight: 40, paddingHorizontal: 14, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  badge: { alignSelf: 'flex-start', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  notice: { borderRadius: 12, borderWidth: 1, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  reveal: { position: 'absolute', top: 0, bottom: 0, width: 48, alignItems: 'center', justifyContent: 'center' },
});

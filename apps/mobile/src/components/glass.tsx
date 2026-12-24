import { BlurTargetView, BlurView } from 'expo-blur';
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { createContext, useContext, useRef, type ComponentRef, type ReactNode, type RefObject } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';
import { useTheme } from '@/lib/theme';

export type GlassMaterial = 'chrome' | 'regular' | 'thick' | 'calm';
export type GlassImplementation = 'liquid-glass' | 'blur' | 'tint' | 'opaque';

/** iOS 26+ with the system Liquid Glass API (checked once; guards against early iOS 26 betas). */
const liquidGlass = Platform.OS === 'ios' && isLiquidGlassAvailable() && isGlassEffectAPIAvailable();
/** Android 12+ (API 31) blurs efficiently with RenderNode; older Android gets the opaque material. */
const androidBlur = Platform.OS === 'android' && typeof Platform.Version === 'number' && Platform.Version >= 31;

type ViewRef = ComponentRef<typeof View>;
const BlurTargetContext = createContext<RefObject<ViewRef | null> | null>(null);

/**
 * Android only blurs what is inside a `BlurTargetView`. Wrap a screen's scrolling content in this,
 * and every `Glass` drawn over it (headers, bars) blurs that content. Elsewhere it is a plain View.
 */
export function GlassBackdrop({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const ref = useRef<ViewRef>(null);
  if (Platform.OS !== 'android') return <View style={[{ flex: 1 }, style]}>{children}</View>;
  return (
    <BlurTargetContext value={ref}>
      <BlurTargetView ref={ref} style={[{ flex: 1 }, style]}>
        {children}
      </BlurTargetView>
    </BlurTargetContext>
  );
}

/** Which implementation `Glass` uses right now, for the gallery and tests. */
export function useGlassImplementation(material: GlassMaterial = 'regular'): GlassImplementation {
  const { reduceTransparency } = useTheme();
  if (reduceTransparency || material === 'thick') return 'opaque';
  if (material === 'calm') return 'tint';
  if (liquidGlass) return 'liquid-glass';
  if (Platform.OS === 'ios' || androidBlur) return 'blur';
  return 'opaque';
}

/**
 * Hobbi glass on native (LIQUID_GLASS_CAPABILITY_MATRIX §2):
 * - iOS 26+: the system Liquid Glass (`GlassView`), tinted and matched to the app theme.
 * - iOS 15–25 and Android 12+: `BlurView` plus the brand tint (denser on Android).
 * - Android < 12, Reduce Transparency, or the in-app switch: the opaque surface.
 * `thick` is always effectively opaque (sheets carry dense content); `calm` never blurs (lists).
 * Opacity is never animated on a glass view or its parents.
 */
export function Glass({ material = 'regular', style, children, ...rest }: ViewProps & { material?: GlassMaterial }) {
  const theme = useTheme();
  const target = useContext(BlurTargetContext);
  const impl = useGlassImplementation(material);
  const m = theme.materials;
  const fill = material === 'chrome' ? m.chrome : m.regular;
  const dense = material === 'chrome' ? m.chromeDense : m.regularDense;
  const border = { borderColor: impl === 'opaque' ? theme.colors.line : m.rim, borderWidth: StyleSheet.hairlineWidth };

  if (impl === 'opaque') {
    return (
      <View {...rest} style={[{ backgroundColor: material === 'thick' ? m.thick.fill : theme.colors.surface }, border, style]}>
        {children}
      </View>
    );
  }
  if (impl === 'tint') {
    return (
      <View {...rest} style={[{ backgroundColor: m.regular.fill }, border, style]}>
        {children}
      </View>
    );
  }
  if (impl === 'liquid-glass') {
    return (
      <GlassView {...rest} glassEffectStyle="regular" colorScheme={theme.scheme} style={[{ overflow: 'hidden' }, style]}>
        {children}
      </GlassView>
    );
  }
  return (
    <View {...rest} style={[{ overflow: 'hidden' }, border, style]}>
      <BlurView
        style={StyleSheet.absoluteFill}
        intensity={Math.round(fill.blur * 2.5)}
        tint={theme.scheme === 'dark' ? 'dark' : 'light'}
        {...(Platform.OS === 'android' && target ? { blurTarget: target, blurMethod: 'dimezisBlurViewSdk31Plus' as const } : {})}
      />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: Platform.OS === 'android' ? dense.fill : fill.fill }]} />
      {children}
    </View>
  );
}

# Liquid Glass Capability Matrix

> **Superseded 2026-12-28 by FD-15** ([DECISIONS.md](DECISIONS.md)). Neither app uses glass any more; surfaces are solid. This document is kept as a record of the earlier design.

Status: **Approved 2026-12-24** (decisions FD-01 to FD-14 in [DECISIONS.md](DECISIONS.md) Part C). The capabilities below were checked against:

- the installed packages in `apps/mobile/node_modules`;
- the Expo SDK 58 docs (glass-effect, blur-view, native-tabs, localization);
- React Native's `AccessibilityInfo` docs;
- the local Next.js 16 docs.

The same component is shown in every material, theme and direction in the prototype ([prototypes/hobbi-liquid-glass.html](prototypes/hobbi-liquid-glass.html), "Component gallery").

## 1. What "Hobbi glass" means

Hobbi glass is an original material system built on the supplied brand:

- **Translucency, tinted with the brand:** a mint-white fill in light mode and a forest fill in dark mode, never neutral grey.
- **A bright top rim:** a 1 px inner highlight.
- **Restrained depth:** the supplied `shadow-1` and `shadow-2`.
- **Brand geometry:** the logo's arch and dot give the shapes for pills and covers.

Glass is reserved for surfaces that **float over content**: navigation, toolbars, sheets, popovers, floating actions, and hero media panels. Lists and dense data sit on calmer surfaces, so the content stays readable and blur layers don't stack.

## 2. Platform matrix

| | Web (`apps/web`) | iOS 26+ (`apps/mobile`) | iOS 15.1–25 | Android 12+ (API 31+) | Android < 12 |
|---|---|---|---|---|---|
| **Native support** | `backdrop-filter` (all evergreen browsers, Safari with the `-webkit-` prefix) | System Liquid Glass through `expo-glass-effect` `GlassView` / `GlassContainer` (installed, ~58.0.6, included in Expo Go) | `GlassView` falls back to a plain `View` | No system glass. `GlassView` renders a plain `View` | Same |
| **Chosen implementation** | CSS material tokens (fill, rim, highlight, blur, saturate) on a `GlassSurface` wrapper and the `glass` variants of shadcn components | `GlassView` (`glassEffectStyle: 'regular' \| 'clear'`, `tintColor` from tokens, `colorScheme` tied to the app theme) for bars, sheets and floating buttons. `NativeTabs` gives the system glass tab bar. | `expo-blur` `BlurView` (`intensity` from tokens) plus the tinted fill | `expo-blur` `BlurView` inside a `BlurTargetView`, `blurMethod="dimezisBlurView"`, with a **more opaque** tint | **Opaque material** (no blur; RenderScript blur is too slow) |
| **Refraction and reflection** | Simulated: a specular gradient on the top rim, saturation boost. No SVG displacement filters (cost, Safari support). | Real, from the system | Simulated highlight only | Simulated highlight only | None |
| **Dependencies** | None beyond Tailwind 4 | `expo-glass-effect` (installed). Build with **Xcode 26+** for the iOS 26 look. | `expo-blur` (proposed) | `expo-blur` (proposed) | none |
| **Expo Go** | n/a | Yes | Yes | Yes | Yes |
| **Reduced transparency** | `@media (prefers-reduced-transparency: reduce)` (Chromium only today) **plus** the in-app switch, which sets `data-material="opaque"` | `AccessibilityInfo.isReduceTransparencyEnabled()` plus `reduceTransparencyChanged` (iOS). When it's on, `glassEffectStyle: 'none'` plus the opaque fill. The system also reduces glass on its own. | Same API, so the BlurView is replaced by the opaque fill | No OS signal. The in-app switch only. | Always opaque |
| **Reduced motion** | `prefers-reduced-motion` means cross-fade only, with no material morphing | `AccessibilityInfo.isReduceMotionEnabled()`. Reanimated `ReduceMotion.System`. | Same | Same (supported on Android) | Same |
| **Fallback** | When `backdrop-filter` isn't supported (`@supports not`), the opaque material | `GlassView` gives a `View` with the opaque material | Opaque | Opaque | Opaque |
| **Performance budget** | At most **2** blurred layers visible at once (the top bar plus one overlay). No blur on list rows or cards. `will-change` only while animating. | System-optimized. Wrap adjacent glass in a `GlassContainer`. Never set opacity below 1 on a glass view or its parents; animate a wrapper and switch the style to `'none'` instead. | At most 2 `BlurView`s | At most 2 `BlurView`s, and none inside a `FlatList` item. Render the `BlurView` after the content it blurs. `borderRadius` is ignored, so use `overflow: 'hidden'`. | n/a |
| **Accessibility** | Text always uses `ink` tokens on fills with an opacity floor (§3), giving ≥ 4.5:1 against a worst-case background. 2 px focus ring outside the surface. | The system adapts vibrancy. The app keeps its own labels and `accessibilityRole` on glass controls. | Same as Android | The tint floor keeps contrast with no OS help | n/a |

**Not promised:** identical refraction on every device. Android and older iOS get a coherent, brand-tinted frosted material, not an imitation of the iOS 26 lensing.

## 3. Material tokens (proposed, part of FD-05)

The opacity floors were chosen so that `ink` text on the material stays ≥ 4.5:1 even over a black (light theme) or white (dark theme) patch. They are verified in Phase 3 with an automated contrast check over a sample of backgrounds.

| Material | Role | Light fill | Dark fill | Blur (web / Android intensity) | Rim / highlight | Used for |
|---|---|---|---|---|---|---|
| `chrome` | Navigation over content | `rgba(244,250,247,.72)` | `rgba(14,26,23,.70)` | 24 px saturate 180% / 60 | `rgba(255,255,255,.6)` / `rgba(255,255,255,.10)` inset 1 px top | Top bars, bottom and tab bars, sidebars, toolbars, floating buttons |
| `regular` | Panels over media | `rgba(255,255,255,.66)` | `rgba(21,35,31,.66)` | 20 px / 50 | same | Hero panel on the activity detail, booking summary, popovers, menus, toasts |
| `thick` | Content-heavy overlays | `rgba(255,255,255,.94)` | `rgba(21,35,31,.94)` | 32 px / 80 | same | Sheets, dialogs, command palette, filters panel |
| `opaque` | Fallback and dense data | `#FFFFFF` (`surface`) | `#15231F` | none | `line` border | Tables, charts, forms in Club and Admin, every reduced-transparency surface |
| `tint-teal` / `tint-coral` | Interactive emphasis | teal at 14% / coral at 16% over `regular` | the same at 22% | inherits | inherits | Selected segment, active tab pill, destructive confirmation surface |

**Rules:**

- **Secondary (muted) text is allowed only on `thick`, `opaque` or `calm` surfaces.** On `chrome` and `regular` glass, text uses `ink` and is set apart by size or weight. Translucent glass can't keep muted text at 4.5:1 over a worst-case backdrop at any opacity that still reads as glass. `packages/design-tokens/src/tokens.spec.ts` enforces this and every other pairing in this table.

- A glass card in a list uses the "calm" variant: the `regular` fill and rim **without** a backdrop blur. It looks the same but costs nothing to composite.
- Text on images never sits directly on the photo. It goes on a `regular` panel, or on a scrim of at least 55% for small overlays.
- Dense Club and Admin tables, charts and long forms always use `opaque` or `thick`.

## 4. Same component, every condition (verification plan)

The Phase 3 component gallery (`/dev/gallery` on web, `dev/gallery` on native) renders each glass component in this matrix:

| Axis | Values |
|---|---|
| Theme | light, dark |
| Material | glass, opaque (reduced transparency) |
| Direction | LTR (en), RTL (ar) |
| Background | flat `bg`, busy category cover, photo (an approved test image), worst case (alternating black and white stripes) |
| State | default, hover or pressed, focus-visible, disabled, loading |

**Automated checks:**

- Playwright screenshots of the gallery for each theme, material and direction.
- An axe contrast scan on the worst-case background.
- A Maestro screenshot flow on an iOS 26 simulator and an Android API 34 emulator.
- Performance: Chrome trace of scrolling E01 and C10 (no long frames > 50 ms on a mid-tier profile). React Native perf monitor while scrolling E01 and E19 on a physical Android device. Each device and result goes in FRONTEND_TEST_RESULTS.md, and untested devices are listed as untested.

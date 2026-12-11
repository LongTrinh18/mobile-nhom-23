import { createContext, useContext } from 'react';
import { Text as NativeText, StyleSheet, type TextProps, type TextStyle } from 'react-native';

/**
 * TikTok Sans (Google Fonts, OFL): the light, compact look of short-video shopping apps; full Vietnamese coverage
 * (every diacritic and ₫ checked). Loaded in app/_layout.tsx. Only 400 / 500 / 600 are shipped: the UI is kept light.
 */
export const fonts = {
  regular: 'TikTokSans_400Regular',
  medium: 'TikTokSans_500Medium',
  semibold: 'TikTokSans_600SemiBold',
  /** "bold" in styles renders as SemiBold: no heavy 700/800 anywhere */
  bold: 'TikTokSans_600SemiBold',
} as const;

type Weight = 400 | 500 | 600 | 700;
function toWeight(value: TextStyle['fontWeight'] | undefined): Weight | undefined {
  if (value == null) return undefined;
  const numeric = value === 'bold' ? 700 : value === 'normal' ? 400 : Number(value);
  if (!Number.isFinite(numeric)) return undefined;
  // One step lighter than asked: 700–900 → SemiBold, 600 → Medium (thin, calm UI; no "shouting" weights).
  return numeric >= 700 ? 700 : numeric >= 600 ? 600 : numeric >= 500 ? 500 : 400;
}
export const fontFor = (weight: Weight) => weight === 700 ? fonts.semibold : weight >= 500 ? fonts.medium : fonts.regular;

// Do not let Android cache fallback measurements under a custom font name before it loads.
export const AppFontsReadyContext = createContext(false);

const InheritedWeight = createContext<Weight>(400);

/**
 * Drop-in replacement for React Native's Text. Android cannot pick a weight from a single
 * custom family, so each weight maps to its own font file; nested Text inherits the parent weight.
 */
export function Text({ style, ...props }: TextProps) {
  const inherited = useContext(InheritedWeight);
  const fontsReady = useContext(AppFontsReadyContext);
  const flat = StyleSheet.flatten(style) as TextStyle | undefined;
  const weight = toWeight(flat?.fontWeight) ?? inherited;
  const family = flat?.fontFamily ?? (fontsReady ? fontFor(weight) : undefined);
  return <InheritedWeight.Provider value={weight}>
    <NativeText {...props} style={[style, { fontFamily: family, fontWeight: family ? 'normal' : weight }]} />
  </InheritedWeight.Provider>;
}

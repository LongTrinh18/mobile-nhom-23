import { Image, StyleSheet } from 'react-native';

/** Cloud logo (a soft cloud on a hanger hook in a blue sky, with sparkles) used in the header. Source: assets/images/logo.svg. */
export function BrandMark({ size = 38 }: { size?: number }) {
  return <Image accessibilityRole="image" accessibilityLabel="Cloud" source={require('../../../assets/images/brand-mark.png')}
    style={[styles.mark, { width: size, height: size, borderRadius: size * 0.24 }]} />;
}
const styles = StyleSheet.create({
  mark: { resizeMode: 'contain' },
});

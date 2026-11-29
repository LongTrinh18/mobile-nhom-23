import { useState } from 'react';
import { ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Text } from '../ui/Text';
import { imagesForColor } from '../../services/product-images';
import { theme } from '../../theme/theme';
import type { Product } from '../../types/shop';
import { ProductPicture } from './ProductPicture';

/**
 * Swipeable photos of ONE colour. Give it `key={color}` so a new colour starts again at its first photo.
 * Without photos it falls back to ProductPicture (category illustration).
 */
export function ProductGallery({ product, color, style }: { product: Product; color: string; style?: StyleProp<ViewStyle> }) {
  const urls = imagesForColor(product, color);
  const [width, setWidth] = useState(0);
  const [page, setPage] = useState(0);
  if (urls.length <= 1) return <ProductPicture product={{ ...product, imageUrl: urls[0] }} style={style} />;
  return <View style={[styles.frame, style]} onLayout={event => setWidth(event.nativeEvent.layout.width)}
    accessibilityLabel={`Ảnh ${product.name}, màu ${color}, ${page + 1} trên ${urls.length}`}>
    {width > 0 && <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} style={StyleSheet.absoluteFill}
      onMomentumScrollEnd={event => setPage(Math.round(event.nativeEvent.contentOffset.x / width))}
      onScroll={event => setPage(Math.round(event.nativeEvent.contentOffset.x / width))} scrollEventThrottle={64}>
      {urls.map(url => <ProductPicture key={url} product={{ ...product, imageUrl: url }} style={{ width, height: '100%' }} />)}
    </ScrollView>}
    <View pointerEvents="none" style={styles.dots}>
      {urls.map((url, i) => <View key={url} style={[styles.dot, i === page && styles.dotOn]} />)}
    </View>
    <View pointerEvents="none" style={styles.counter}><Text style={styles.counterText}>{page + 1}/{urls.length}</Text></View>
  </View>;
}

const styles = StyleSheet.create({
  frame: { overflow: 'hidden', backgroundColor: theme.colors.canvas },
  dots: { position: 'absolute', bottom: 12, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.6)' },
  dotOn: { width: 16, backgroundColor: '#fff' },
  counter: { position: 'absolute', right: 12, bottom: 10, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, backgroundColor: 'rgba(22,24,35,0.55)' },
  counterText: { color: '#fff', fontSize: 11, fontWeight: '600' },
});

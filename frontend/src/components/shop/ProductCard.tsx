import { useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter, useLocalSearchParams, usePathname } from 'expo-router';
import { Pressable, StyleSheet, View, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native';
import { Text } from '../ui/Text';
import { Price } from '../ui/Price';
import { theme } from '../../theme/theme';
import { formatVnd, type Product } from '../../types/shop';
import { discountPercent } from '../../data/home-sections';
import { swatchColor, swatchNeedsBorder } from '../../data/colors';
import { productTarget, routeContext } from '../../navigation/routes';
import { imageForColor, productColors } from '../../services/product-images';
import { ProductPicture } from './ProductPicture';

export type ProductCardProps = {
  product: Product;
  /** variantId: first SKU of the colour picked on the card, if any */
  onPress?: (product: Product, variantId?: string) => void;
  width?: DimensionValue;
  style?: StyleProp<ViewStyle>;
};

/** Colour dots. With onSelect they become buttons: the card photo switches to that colour. */
export function Swatches({ colors, size = 10, selected, onSelect }: {
  colors: string[]; size?: number; selected?: string | null; onSelect?: (color: string) => void;
}) {
  return <View style={styles.swatches}>
    {colors.slice(0, 5).map(name => {
      const hex = swatchColor(name);
      const dot = [{ width: size, height: size, borderRadius: size / 2, backgroundColor: hex }, swatchNeedsBorder(hex) && styles.swatchBorder];
      if (!onSelect) return <View key={name} accessibilityLabel={'Màu ' + name} style={dot} />;
      const on = selected === name;
      return <Pressable key={name} accessibilityRole="button" accessibilityLabel={'Xem màu ' + name} accessibilityState={{ selected: on }}
        hitSlop={6} onPress={() => onSelect(name)} style={[styles.swatchRing, on && styles.swatchRingOn]}>
        <View style={dot} />
      </Pressable>;
    })}
    {colors.length > 5 && <Text style={styles.more}>+{colors.length - 5}</Text>}
  </View>;
}

export function Tag({ label, tone = 'primary' }: { label: string; tone?: 'primary' | 'neutral' | 'success' }) {
  return <View style={[styles.tag, tone === 'neutral' && styles.tagNeutral, tone === 'success' && styles.tagSuccess]}>
    <Text style={[styles.tagText, tone === 'neutral' && styles.tagTextNeutral, tone === 'success' && styles.tagTextSuccess]}>{label}</Text>
  </View>;
}

/** A single product tile. Its container owns spacing and column width. */
export function ProductCard({ product, onPress, width = '100%', style }: ProductCardProps) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useLocalSearchParams();
  const discount = discountPercent(product);
  const sizes = [...new Set(product.variants.map(variant => variant.size))];
  const colors = productColors(product);
  // Tapping a colour dot previews that colour's photo; opening the card then pre-selects it on the detail page.
  const [color, setColor] = useState<string | null>(null);
  const picture = color ? { ...product, imageUrl: imageForColor(product, color) } : product;
  const variantId = color ? product.variants.find(variant => variant.color === color)?.id : undefined;
  function openProduct() {
    if (onPress) onPress(product, variantId);
    else router.push(productTarget(product.id, { ...routeContext(params), origin: pathname === '/' ? 'home' : pathname === '/cart' ? 'cart' : 'products',
      ...(variantId ? { variantId } : {}) }));
  }
  // The colour dots are buttons, and a button cannot sit inside another button (invalid on web). So the whole-card
  // tap target is a full-size button *behind* the content; the content ignores touches (they fall through to it)
  // except the dots, which sit on top as sibling buttons.
  const [pressed, setPressed] = useState(false);
  return <View style={[styles.card, { width }, style, pressed && styles.pressed]}>
    <Pressable accessibilityRole="button" accessibilityLabel={'Xem ' + product.name + ', ' + formatVnd(product.priceVnd)}
      accessibilityHint="Mở chi tiết sản phẩm" onPress={openProduct} onPressIn={() => setPressed(true)} onPressOut={() => setPressed(false)}
      style={StyleSheet.absoluteFill} />
    <View pointerEvents="none" aria-hidden><ProductPicture product={picture} style={styles.media} /></View>
    <View style={styles.body} pointerEvents="box-none">
      <Text pointerEvents="none" aria-hidden style={styles.name} numberOfLines={2}>{product.name}</Text>
      <View style={styles.tags} pointerEvents="box-none">
        <View style={styles.tags} pointerEvents="none" aria-hidden>
          {discount > 0 && <Tag label={'-' + discount + '%'} />}
          {sizes.length > 0 && <Tag tone="neutral" label={sizes.length > 1 ? sizes[0] + '–' + sizes[sizes.length - 1] : sizes[0]} />}
        </View>
        <Swatches colors={colors} size={colors.length > 1 ? 12 : 10} selected={color}
          onSelect={colors.length > 1 ? value => setColor(current => current === value ? null : value) : undefined} />
      </View>
      {!!product.rating?.count && <View style={styles.ratingRow} pointerEvents="none" accessibilityLabel={`${product.rating.avg} sao, ${product.rating.count} đánh giá`}>
        <Ionicons name="star" size={11} color="#F5A524" />
        <Text style={styles.ratingText}>{product.rating.avg.toFixed(1).replace('.', ',')} ({product.rating.count})</Text>
      </View>}
      <View style={styles.priceRow} pointerEvents="none" aria-hidden>
        <Price value={product.priceVnd} size={16} />
        {discount > 0 && <Price value={product.basePriceVnd!} size={11} weight="500" color={theme.colors.subtle} strike />}
      </View>
    </View>
  </View>;
}
const styles = StyleSheet.create({
  card: { minWidth: 0, backgroundColor: theme.colors.surface, borderRadius: theme.radius.md, overflow: 'hidden' },
  pressed: { opacity: 0.85 },
  media: { width: '100%', aspectRatio: 1 },
  body: { padding: 8, gap: 6 },
  name: { fontSize: 13, lineHeight: 18, color: theme.colors.ink, minHeight: 36 },
  tags: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 4, minHeight: 18 },
  tag: { paddingHorizontal: 4, height: 18, justifyContent: 'center', borderRadius: 3, backgroundColor: theme.colors.blushSoft },
  tagNeutral: { backgroundColor: theme.colors.soft },
  tagSuccess: { backgroundColor: theme.colors.successSoft },
  tagText: { fontSize: 10, lineHeight: 13, fontWeight: '600', color: theme.colors.blush },
  tagTextNeutral: { color: theme.colors.muted },
  tagTextSuccess: { color: theme.colors.success },
  swatches: { flexDirection: 'row', alignItems: 'center', gap: 3, marginLeft: 2 },
  swatchBorder: { borderWidth: 1, borderColor: theme.colors.borderStrong },
  swatchRing: { padding: 2, borderRadius: 99, borderWidth: 1.5, borderColor: 'transparent' },
  swatchRingOn: { borderColor: theme.colors.primary },
  more: { fontSize: 10, color: theme.colors.muted, marginLeft: 2 },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 6 },
  ratingRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: -2 },
  ratingText: { fontSize: 11, color: theme.colors.muted },
});

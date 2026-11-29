/**
 * Product and order cards inside the chat (shop-chat style): thin type, square photos, brand-blue prices,
 * a single product as a row card, several products as a horizontal strip, orders as a compact receipt.
 */
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { db } from '../../api/client';
import { ORDER_STATUS_LABEL } from '../../api/format';
import type { OrderStatus } from '../../api/types';
import { imageForColorCode } from '../../services/product-images';
import { theme } from '../../theme/theme';
import { formatVnd, type Product } from '../../types/shop';
import { ProductPicture } from '../shop/ProductPicture';
import { Text } from '../ui/Text';

export type OrderBrief = {
  order_code: string; status: OrderStatus; total_amount: number;
  items: { quantity: number; product_id: string; variant: { color_code: string; color_name: string; size: string; product: { name: string } | null } | null }[];
};

/** Order card data (RLS: the customer's own orders; managers: their store's orders). Fetched once per id per screen. */
export function useOrderBriefs(ids: string[]) {
  const [briefs, setBriefs] = useState<Record<string, OrderBrief | null>>({});
  const requested = useRef(new Set<string>());
  const key = [...new Set(ids)].sort().join(',');
  useEffect(() => {
    const missing = key ? key.split(',').filter(id => !requested.current.has(id)) : [];
    if (!missing.length) return;
    missing.forEach(id => requested.current.add(id));
    void db().from('orders')
      .select('id, order_code, status, total_amount, items:order_items(quantity, product_id, variant:product_variants(color_code, color_name, size, product:products(name)))')
      .in('id', missing).then(({ data }) => {
        const found = Object.fromEntries((data ?? []).map(row => [row.id as string, row as unknown as OrderBrief]));
        setBriefs(prev => ({ ...prev, ...Object.fromEntries(missing.map(id => [id, found[id] ?? null])) }));
      });
  }, [key]);
  return briefs;
}

const statusColor: Record<OrderStatus, string> = {
  pending: theme.colors.warning, confirmed: theme.colors.info, ready_for_pickup: theme.colors.success, shipping: theme.colors.info,
  delivered: theme.colors.success, completed: theme.colors.success, delivery_failed: theme.colors.danger,
  cancelled: theme.colors.muted, expired: theme.colors.muted,
};

function PriceLine({ product, size = 15 }: { product: Product; size?: number }) {
  const discounted = product.basePriceVnd && product.basePriceVnd > product.priceVnd;
  return <View style={styles.priceLine}>
    <Text style={[styles.price, { fontSize: size }]}>{formatVnd(product.priceVnd)}</Text>
    {discounted && <Text style={styles.oldPrice}>{formatVnd(product.basePriceVnd!)}</Text>}
  </View>;
}

/** One product: photo left, two-line name, price, a small "Xem" pill. */
export function ChatProductRow({ product, onPress }: { product: Product; onPress: () => void }) {
  return <Pressable accessibilityRole="link" accessibilityLabel={`Xem sản phẩm ${product.name}, ${formatVnd(product.priceVnd)}`} onPress={onPress}
    style={({ pressed }) => [styles.card, styles.row, pressed && styles.pressed]}>
    <ProductPicture product={product} style={styles.rowImage} />
    <View style={styles.rowBody}>
      <Text style={styles.name} numberOfLines={2}>{product.name}</Text>
      {!!product.rating?.count && <Text style={styles.meta}>★ {product.rating.avg.toFixed(1).replace('.', ',')} · {product.rating.count} đánh giá</Text>}
      <View style={styles.rowFooter}>
        <PriceLine product={product} />
        <View style={[styles.pill, styles.pillFill]}><Text style={styles.pillText}>Xem</Text></View>
      </View>
    </View>
  </Pressable>;
}

/** Several products: a horizontal strip of square tiles. */
export function ChatProductStrip({ products, onOpen }: { products: Product[]; onOpen: (id: string) => void }) {
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip} style={styles.stripScroll}>
    {products.map(product => <Pressable key={product.id} accessibilityRole="link"
      accessibilityLabel={`Xem sản phẩm ${product.name}, ${formatVnd(product.priceVnd)}`} onPress={() => onOpen(product.id)}
      style={({ pressed }) => [styles.card, styles.tile, pressed && styles.pressed]}>
      <ProductPicture product={product} style={styles.tileImage} />
      <View style={styles.tileBody}>
        <Text style={styles.tileName} numberOfLines={2}>{product.name}</Text>
        <PriceLine product={product} size={14} />
      </View>
    </Pressable>)}
  </ScrollView>;
}

/** Order receipt: code + coloured status, first item with photo, total and "Xem chi tiết". */
export function ChatOrderCard({ brief, products, onPress }: { brief: OrderBrief | null | undefined; products?: readonly Product[]; onPress?: () => void }) {
  if (!brief) return <View style={[styles.card, styles.order]}><Text style={styles.meta}>Đơn hàng</Text></View>;
  const items = brief.items ?? [];
  const first = items[0];
  const product = first ? products?.find(p => p.id === first.product_id) : undefined;
  const name = first?.variant?.product?.name ?? 'Sản phẩm';
  const count = items.reduce((sum, item) => sum + item.quantity, 0);
  const label = ORDER_STATUS_LABEL[brief.status] ?? brief.status;
  return <Pressable accessibilityRole={onPress ? 'link' : undefined} disabled={!onPress} onPress={onPress}
    accessibilityLabel={`Đơn ${brief.order_code}, ${label}, tổng ${formatVnd(brief.total_amount)}`}
    style={({ pressed }) => [styles.card, styles.order, pressed && styles.pressed]}>
    <View style={styles.orderHead}>
      <Text style={styles.orderCode} numberOfLines={1}>Đơn {brief.order_code}</Text>
      <Text style={[styles.status, { color: statusColor[brief.status] ?? theme.colors.muted }]}>{label}</Text>
    </View>
    {first && <View style={styles.orderItem}>
      <ProductPicture product={product ? { ...product, imageUrl: imageForColorCode(product, first.variant?.color_code) } : { name, category: name }}
        style={styles.orderImage} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.name} numberOfLines={1}>{name}</Text>
        {!!first.variant && <Text style={styles.meta}>{first.variant.color_name} · {first.variant.size}</Text>}
        {items.length > 1 && <Text style={styles.meta}>và {items.length - 1} sản phẩm khác</Text>}
      </View>
      <Text style={styles.meta}>x{first.quantity}</Text>
    </View>}
    <View style={styles.orderFoot}>
      <Text style={styles.total}>{count} sản phẩm · Tổng <Text style={styles.totalValue}>{formatVnd(brief.total_amount)}</Text></Text>
      {!!onPress && <View style={[styles.pill, styles.pillOutline]}><Text style={[styles.pillText, styles.pillOutlineText]}>Xem chi tiết</Text></View>}
    </View>
  </Pressable>;
}

const styles = StyleSheet.create({
  card: { backgroundColor: theme.colors.surface, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.colors.border, overflow: 'hidden' },
  pressed: { opacity: 0.85 },
  // single product row
  row: { flexDirection: 'row', gap: 10, padding: 8, width: 268 },
  rowImage: { width: 76, height: 76, borderRadius: 6 },
  rowBody: { flex: 1, gap: 3, justifyContent: 'space-between' },
  rowFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  name: { fontSize: 13, lineHeight: 18, color: theme.colors.ink },
  meta: { fontSize: 11, color: theme.colors.muted },
  priceLine: { flexDirection: 'row', alignItems: 'baseline', gap: 5, flexShrink: 1 },
  price: { color: theme.colors.price, fontWeight: '600' },
  oldPrice: { fontSize: 11, color: theme.colors.subtle, textDecorationLine: 'line-through' },
  pill: { paddingHorizontal: 12, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  pillFill: { backgroundColor: theme.colors.primary, backgroundImage: theme.gradient.brand },
  pillText: { color: '#fff', fontSize: 12, fontWeight: '500' },
  pillOutline: { backgroundColor: 'transparent', borderWidth: 1, borderColor: theme.colors.borderStrong },
  pillOutlineText: { color: theme.colors.ink },
  // several products
  stripScroll: { maxWidth: 300, flexGrow: 0 },
  strip: { gap: 8, paddingRight: 4 },
  tile: { width: 128 },
  tileImage: { width: 128, height: 128 },
  tileBody: { padding: 8, gap: 4 },
  tileName: { fontSize: 12, lineHeight: 16, color: theme.colors.ink, minHeight: 32 },
  // order
  order: { width: 268 },
  orderHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 10, paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border },
  orderCode: { flex: 1, fontSize: 12, color: theme.colors.text },
  status: { fontSize: 12, fontWeight: '500' },
  orderItem: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10 },
  orderImage: { width: 52, height: 52, borderRadius: 6 },
  orderFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 10, paddingBottom: 10 },
  total: { flexShrink: 1, fontSize: 12, color: theme.colors.muted },
  totalValue: { fontSize: 13, color: theme.colors.price, fontWeight: '600' },
});

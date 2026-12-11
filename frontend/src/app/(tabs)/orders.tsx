import { useCallback, useEffect, useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../../components/ui/Text';
import { canCustomerCancel, cancelOrder, getOrderDetail, getOrders, type OrderListItem } from '../../api/orderApi';
import { getMyReviewableItems } from '../../api/reviewApi';
import type { OrderCatalogSnapshot, OrderDetail, OrderStatus } from '../../api/types';
import { DestinationState } from '../../components/navigation/DestinationState';
import { useTabBarInset } from '../../components/navigation/AppTabBar';
import { Button } from '../../components/shop/Button';
import { ProductPicture } from '../../components/shop/ProductPicture';
import { Badge, Card, Chip, Divider, Notice, Row } from '../../components/ui/primitives';
import { cartErrorMessage, useCart } from '../../context/CartContext';
import { confirmAction, notify } from '../../lib/feedback';
import { useCatalog } from '../../features/catalog/useCatalog';
import { firstParam, loginTarget } from '../../navigation/routes';
import { mediaUrl } from '../../api/media';
import { imageForColorCode } from '../../services/product-images';
import { theme } from '../../theme/theme';
import { formatVnd, type Product } from '../../types/shop';

type Tone = 'info' | 'warning' | 'danger' | 'success' | 'neutral';
const statusInfo: Record<OrderStatus, { label: string; tone: Tone }> = {
  pending: { label: 'Chờ xác nhận', tone: 'warning' },
  confirmed: { label: 'Đã xác nhận', tone: 'info' },
  ready_for_pickup: { label: 'Sẵn sàng nhận', tone: 'success' },
  shipping: { label: 'Đang giao', tone: 'info' },
  delivered: { label: 'Đã giao', tone: 'success' },
  delivery_failed: { label: 'Giao thất bại', tone: 'danger' },
  completed: { label: 'Đã nhận hàng', tone: 'success' },
  cancelled: { label: 'Đã hủy', tone: 'neutral' },
  expired: { label: 'Quá hạn nhận', tone: 'danger' },
};
const filters = [
  { key: 'all', label: 'Tất cả', statuses: [] as OrderStatus[] },
  { key: 'active', label: 'Đang xử lý', statuses: ['pending', 'confirmed', 'ready_for_pickup', 'shipping'] as OrderStatus[] },
  { key: 'done', label: 'Hoàn thành', statuses: ['completed', 'delivered'] as OrderStatus[] },
  { key: 'closed', label: 'Đã hủy', statuses: ['cancelled', 'expired', 'delivery_failed'] as OrderStatus[] },
] as const;
/** Photo of an order line in the colour that was bought (falls back to the category illustration). */
type PictureFor = (productId: string, colorCode: string | null | undefined, name: string) => Pick<Product, 'imageUrl' | 'name' | 'category'> & Partial<Product>;

function historicalPicture(pictureFor: PictureFor, line: OrderCatalogSnapshot & { product_id: string; variant: { color_code: string } | null }, name: string) {
  const picture = pictureFor(line.product_id, line.variant?.color_code, name);
  return line.product_name_snapshot ? { ...picture, name, imageUrl: mediaUrl(line.image_bucket_snapshot ?? null, line.image_path_snapshot ?? null) ?? undefined } : picture;
}

function OrderPreview({ order, pictureFor }: { order: OrderListItem; pictureFor: PictureFor }) {
  const lines = order.items ?? [];
  const first = lines[0];
  if (!first) return null;
  const name = first.variant?.product?.name ?? 'Sản phẩm';
  const rest = lines.slice(1);
  return <View style={styles.preview}>
    <ProductPicture product={historicalPicture(pictureFor, first, name)} style={styles.previewImage} />
    <View style={{ flex: 1, gap: 3 }}>
      <Text style={styles.lineName} numberOfLines={2}>{name}</Text>
      {!!first.variant && <Text style={styles.variantTag}>{first.variant.color_name} · {first.variant.size}</Text>}
      <Text style={styles.lineQty}>x{first.quantity}</Text>
    </View>
    {rest.length > 0 && <View style={styles.more3}>
      {rest.slice(0, 2).map((line, i) => <ProductPicture key={i}
        product={historicalPicture(pictureFor, line, line.variant?.product?.name ?? 'Sản phẩm')} style={styles.moreImage} />)}
      <Text style={styles.moreCount}>+{rest.length} món</Text>
    </View>}
  </View>;
}

const pickupSteps: OrderStatus[] = ['pending', 'confirmed', 'ready_for_pickup', 'completed'];
const deliverySteps: OrderStatus[] = ['pending', 'confirmed', 'shipping', 'delivered'];

function formatDate(value: string) {
  const date = new Date(value);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())} · ${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
}

function Progress({ order }: { order: OrderListItem }) {
  const steps = order.fulfillment_type === 'delivery' ? deliverySteps : pickupSteps;
  const index = steps.indexOf(order.status);
  if (index < 0) return null;
  return <View style={styles.progress}>
    {steps.map((step, i) => <View key={step} style={styles.progressStep}>
      <View style={[styles.progressDot, i <= index && styles.progressDotOn]}>{i < index && <Ionicons name="checkmark" size={12} color="#fff" />}</View>
      <Text style={[styles.progressLabel, i <= index && styles.progressLabelOn]} numberOfLines={2}>{statusInfo[step].label}</Text>
    </View>)}
  </View>;
}

/** productId → my rating (0 = received but not reviewed yet) */
type ReviewState = Record<string, number>;

function OrderCard({ order, onChanged, pictureFor, reviewed, focused = false }: {
  order: OrderListItem; onChanged: () => void; pictureFor: PictureFor; reviewed: ReviewState;
  /** opened from a link (chat order card): start expanded and highlighted */
  focused?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(focused);
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  useEffect(() => {
    if (!focused) return;
    let active = true;
    getOrderDetail(order.id).then(next => { if (active) setDetail(next); })
      .catch(e => { if (active) setDetailError(cartErrorMessage(e)); });
    return () => { active = false; };
  }, [focused, order.id]);
  const [cancelling, setCancelling] = useState(false);
  const status = statusInfo[order.status] ?? { label: order.status, tone: 'neutral' as Tone };
  const delivery = order.fulfillment_type === 'delivery';
  const itemCount = order.items?.reduce((sum, item) => sum + item.quantity, 0) ?? 0;

  function toggle() {
    const next = !open;
    setOpen(next);
    if (next && !detail) {
      setDetailError(null);
      getOrderDetail(order.id).then(setDetail).catch(e => setDetailError(cartErrorMessage(e)));
    }
  }
  async function cancel() {
    if (!(await confirmAction('Hủy đơn ' + order.order_code, 'Hàng đang giữ sẽ được trả lại cửa hàng. Bạn chắc chắn muốn hủy?', 'Hủy đơn', true))) return;
    setCancelling(true);
    try { await cancelOrder(order.id, 'Khách hủy trên ứng dụng'); onChanged(); }
    catch (e) { notify('Chưa hủy được đơn', cartErrorMessage(e)); }
    finally { setCancelling(false); }
  }
  return <Card style={focused ? styles.focused : undefined}>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={'Đơn ' + order.order_code + ', ' + status.label}
      onPress={toggle} style={styles.cardHead}>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={styles.code}>{order.order_code}</Text>
        <Text style={styles.date}>{formatDate(order.created_at)}</Text>
      </View>
      <Badge label={status.label} tone={status.tone} />
    </Pressable>
    <View style={styles.where}>
      <Ionicons name={delivery ? 'bicycle-outline' : 'storefront-outline'} size={18} color={theme.colors.muted} />
      <Text style={styles.whereText} numberOfLines={2}>{delivery ? 'Giao đến: ' + (order.delivery_address ?? '') : 'Nhận tại: ' + (order.branch?.name ?? 'Cửa hàng')}</Text>
    </View>
    {order.status === 'ready_for_pickup' && order.pickup_deadline && <Notice tone="success">
      {'Hàng đã sẵn sàng. Vui lòng đến nhận trước ' + formatDate(order.pickup_deadline) + '.'}
    </Notice>}
    {!open && <OrderPreview order={order} pictureFor={pictureFor} />}
    <View style={styles.totalRow}>
      <Text style={styles.count}>{itemCount} sản phẩm</Text>
      <Text style={styles.total}>{formatVnd(order.total_amount)}</Text>
    </View>
    <Pressable accessibilityRole="button" onPress={toggle} style={styles.more}>
      <Text style={styles.moreText}>{open ? 'Thu gọn' : 'Xem chi tiết'}</Text>
      <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={theme.colors.primary} />
    </Pressable>
    {open && <View style={styles.detail}>
      <Progress order={order} />
      {detailError ? <Notice tone="danger">{detailError}</Notice>
        : !detail ? <ActivityIndicator color={theme.colors.primary} />
        : detail.items.map(item => <View key={item.id} style={styles.line}>
          <ProductPicture product={historicalPicture(pictureFor, item, item.variant?.product?.name ?? 'Sản phẩm')} style={styles.lineImage} />
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={styles.lineName} numberOfLines={2}>{item.variant?.product?.name ?? 'Sản phẩm'}</Text>
            {!!item.variant && <Text style={styles.variantTag}>{item.variant.color_name} · {item.variant.size}</Text>}
            <View style={styles.linePriceRow}>
              <Text style={styles.lineQty}>{formatVnd(item.unit_price)} x{item.quantity}</Text>
              <Text style={styles.linePrice}>{formatVnd(item.unit_price * item.quantity)}</Text>
            </View>
            {(order.status === 'completed' || order.status === 'delivered') && item.product_id in reviewed && <Pressable accessibilityRole="button"
              onPress={() => router.push({ pathname: '/reviews/write', params: { productId: item.product_id } } as any)} style={styles.reviewButton}>
              <Ionicons name={reviewed[item.product_id] ? 'star' : 'star-outline'} size={13} color={reviewed[item.product_id] ? '#F5A524' : theme.colors.primary} />
              <Text style={styles.reviewText}>{reviewed[item.product_id] ? `Bạn đã đánh giá ${reviewed[item.product_id]}★ · Sửa` : 'Đánh giá sản phẩm'}</Text>
            </Pressable>}
          </View>
        </View>)}
      <Divider />
      <Row label="Tiền hàng" value={formatVnd(order.subtotal_amount ?? order.total_amount)} />
      {order.discount_amount > 0 && <Row label={'Giảm giá' + (order.voucher_code ? ' (' + order.voucher_code + ')' : '')} value={'−' + formatVnd(order.discount_amount)} valueColor={theme.colors.success} />}
      {delivery && <Row label="Phí giao hàng" value={order.shipping_fee ? formatVnd(order.shipping_fee) : 'Miễn phí'} />}
      <Row label="Người nhận" value={order.customer_name + ' · ' + order.customer_phone} />
      {!delivery && !!order.branch?.address && <Text style={styles.note}>{order.branch.address}</Text>}
      {!!order.note && <Text style={styles.note}>Ghi chú: {order.note}</Text>}
      <Button title="Hỏi cửa hàng về đơn này" variant="outline" size="sm" icon="chatbubbles-outline"
        onPress={() => router.push({ pathname: '/chatbot', params: { orderId: order.id } })} />
      {canCustomerCancel(order.status) && <Button title="Hủy đơn hàng" variant="danger" size="sm" icon="close-circle-outline" loading={cancelling} onPress={() => { void cancel(); }} />}
    </View>}
  </Card>;
}

export default function OrdersScreen() {
  const router = useRouter();
  const { userId, loading: authLoading } = useCart();
  const catalog = useCatalog();
  const [reviewed, setReviewed] = useState<{ owner: string; map: ReviewState } | null>(null);
  useFocusEffect(useCallback(() => {
    const owner = userId;
    if (!owner) return;
    let active = true;
    getMyReviewableItems().then(items => {
      if (active) setReviewed({ owner, map: Object.fromEntries(items.map(i => [i.product_id, i.rating ?? 0])) });
    }).catch(() => { /* review buttons are optional (migration 12) */ });
    return () => { active = false; };
  }, [userId]));
  const pictureFor: PictureFor = (productId, colorCode, name) => {
    const product = catalog.data?.products.find(item => item.id === productId);
    return product ? { ...product, imageUrl: imageForColorCode(product, colorCode) } : { name, category: name };
  };
  const [attempt, setAttempt] = useState(0);
  // The account screen's shortcuts open this tab on a filter (?filter=active|done);
  // a chat order card opens it on one order (?orderId=…): shown first, expanded.
  const params = useLocalSearchParams();
  const requestedFilter = firstParam(params.filter);
  const focusId = firstParam(params.orderId);
  const filterFor = (key: string) => filters.find(item => item.key === key)?.key;
  const [filter, setFilter] = useState<(typeof filters)[number]['key']>(() => filterFor(requestedFilter) ?? 'all');
  const [seenFilter, setSeenFilter] = useState(requestedFilter);
  if (requestedFilter !== seenFilter) {
    // a new shortcut was tapped while the tab stayed mounted: adjust state during render, not in an effect
    setSeenFilter(requestedFilter);
    const match = filterFor(requestedFilter);
    if (match) setFilter(match);
  }
  const [seenFocus, setSeenFocus] = useState(focusId);
  if (focusId !== seenFocus) {
    setSeenFocus(focusId);
    if (focusId) setFilter('all');   // make sure the linked order is not hidden by a filter
  }
  const tabInset = useTabBarInset();
  const [refreshing, setRefreshing] = useState(false);
  const [result, setResult] = useState<{ owner: string; request: number; orders: OrderListItem[]; error: string | null } | null>(null);
  useFocusEffect(useCallback(() => {
    let active = true;
    if (!userId) return;
    void getOrders().then(orders => {
      if (active) setResult({ owner: userId, request: attempt, orders: orders.filter(order => order.user_id === userId), error: null });
    }).catch(error => {
      if (active) setResult({ owner: userId, request: attempt, orders: [], error: cartErrorMessage(error) });
    }).finally(() => { if (active) setRefreshing(false); });
    return () => { active = false; };
  }, [userId, attempt]));
  const reload = () => { setRefreshing(true); setAttempt(n => n + 1); };
  const current = result?.owner === userId ? result : null;
  const loading = authLoading || Boolean(userId && !current);
  const statuses = filters.find(item => item.key === filter)?.statuses ?? [];
  const visible = (current?.orders ?? []).filter(order => !statuses.length || (statuses as readonly OrderStatus[]).includes(order.status))
    .sort((a, b) => Number(b.id === focusId) - Number(a.id === focusId));   // linked order first, others keep their order
  const activeCount = (current?.orders ?? []).filter(order => (filters[1].statuses as readonly OrderStatus[]).includes(order.status)).length;

  return <ScrollView style={styles.page} contentContainerStyle={[styles.content, { paddingBottom: 32 + tabInset }]}
    refreshControl={userId ? <RefreshControl refreshing={refreshing} onRefresh={reload} tintColor={theme.colors.primary} colors={[theme.colors.primary]} /> : undefined}>
    <View style={styles.header}>
      <Text accessibilityRole="header" style={styles.title}>Đơn hàng của tôi</Text>
      {!!current?.orders.length && <Text style={styles.subtitle}>{activeCount ? activeCount + ' đơn đang xử lý · ' : ''}kéo xuống để cập nhật</Text>}
    </View>
    {loading ? <ActivityIndicator accessibilityLabel="Đang tải đơn hàng" color={theme.colors.primary} style={{ marginTop: 40 }} />
      : !userId ? <DestinationState icon="receipt-outline" title="Theo dõi đơn hàng của bạn"
        description="Đăng nhập để xem đơn hàng và trạng thái nhận hàng tại cửa hàng."
        actionLabel="Đăng nhập" onAction={() => router.push(loginTarget({ pathname: '/orders' }) as never)} />
      : current?.error ? <DestinationState icon="cloud-offline-outline" title="Chưa tải được đơn hàng" description={current.error}
        actionLabel="Thử lại" onAction={() => { setResult(null); setAttempt(n => n + 1); }} />
      : !current?.orders.length ? <DestinationState icon="bag-outline" title="Bạn chưa có đơn hàng"
        description="Đơn hàng đã đặt sẽ xuất hiện tại đây để bạn theo dõi."
        actionLabel="Khám phá sản phẩm" onAction={() => router.navigate('/products')} />
      : <>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
          {filters.map(item => <Chip key={item.key} label={item.label} selected={filter === item.key} onPress={() => setFilter(item.key)} />)}
        </ScrollView>
        {visible.length ? visible.map(order => <OrderCard key={order.id + order.status + (order.id === focusId ? ':focus' : '')} order={order}
          onChanged={reload} pictureFor={pictureFor} focused={order.id === focusId}
          reviewed={reviewed?.owner === userId ? reviewed.map : {}} />)
          : <Text style={styles.empty}>Không có đơn nào trong mục này.</Text>}
      </>}
  </ScrollView>;
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: theme.colors.background },
  focused: { borderWidth: 1.5, borderColor: theme.colors.primary }, content: { padding: 16, paddingBottom: 32, gap: 12 },
  header: { gap: 2 },
  title: { fontSize: 24, fontWeight: '800', color: theme.colors.ink }, subtitle: { fontSize: 13, color: theme.colors.muted },
  filters: { gap: 8, paddingRight: 8 },
  empty: { textAlign: 'center', color: theme.colors.muted, marginTop: 24 },
  cardHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  code: { fontWeight: '800', fontSize: 16, color: theme.colors.ink }, date: { color: theme.colors.muted, fontSize: 12 },
  where: { flexDirection: 'row', gap: 8, alignItems: 'center' }, whereText: { flex: 1, color: theme.colors.text, fontSize: 13 },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  count: { color: theme.colors.muted, fontSize: 13 }, total: { color: theme.colors.price, fontWeight: '900', fontSize: 17 },
  more: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 36, borderTopWidth: 1, borderTopColor: theme.colors.soft, paddingTop: 8 },
  moreText: { color: theme.colors.primary, fontWeight: '700', fontSize: 13 },
  detail: { gap: 10 },
  progress: { flexDirection: 'row', gap: 4, paddingVertical: 4 },
  progressStep: { flex: 1, alignItems: 'center', gap: 6 },
  progressDot: { width: 22, height: 22, borderRadius: 11, backgroundColor: theme.colors.border, alignItems: 'center', justifyContent: 'center' },
  progressDotOn: { backgroundColor: theme.colors.success },
  progressLabel: { fontSize: 11, color: theme.colors.subtle, textAlign: 'center' },
  progressLabelOn: { color: theme.colors.ink, fontWeight: '700' },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  lineImage: { width: 56, height: 56, borderRadius: theme.radius.md },
  linePriceRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  reviewButton: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 4,
    borderRadius: 12, borderWidth: 1, borderColor: theme.colors.primary },
  reviewText: { fontSize: 12, fontWeight: '600', color: theme.colors.primary },
  variantTag: { alignSelf: 'flex-start', fontSize: 11, color: theme.colors.muted, backgroundColor: theme.colors.soft,
    paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, overflow: 'hidden' },
  preview: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  previewImage: { width: 72, height: 72, borderRadius: theme.radius.md },
  more3: { alignItems: 'flex-end', gap: 4 },
  moreImage: { width: 34, height: 34, borderRadius: theme.radius.sm },
  moreCount: { fontSize: 11, color: theme.colors.muted, fontWeight: '600' },
  lineName: { flex: 1, fontSize: 13, fontWeight: '700', color: theme.colors.ink },
  lineQty: { fontSize: 13, color: theme.colors.muted },
  linePrice: { fontSize: 13, fontWeight: '700', color: theme.colors.ink, minWidth: 82, textAlign: 'right' },
  note: { fontSize: 12, color: theme.colors.muted, lineHeight: 17 },
});

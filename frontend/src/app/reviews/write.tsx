import { useEffect, useState } from 'react';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { friendlyMessage } from '../../api/errors';
import { deleteMyReview, getMyReview, getMyReviewableItems, submitProductReview } from '../../api/reviewApi';
import type { ProductReview, ReviewableItem } from '../../api/types';
import { DestinationState } from '../../components/navigation/DestinationState';
import { TitleHeader } from '../../components/navigation/TitleHeader';
import { StarInput } from '../../components/reviews/ReviewParts';
import { Button } from '../../components/shop/Button';
import { Input } from '../../components/shop/Input';
import { ProductPicture } from '../../components/shop/ProductPicture';
import { Card, Chip, Notice } from '../../components/ui/primitives';
import { Text } from '../../components/ui/Text';
import { useAuth } from '../../context/AuthContext';
import { useCatalog } from '../../features/catalog/useCatalog';
import { confirmAction, notify } from '../../lib/feedback';
import { firstParam, loginTarget } from '../../navigation/routes';
import { imageForColorCode } from '../../services/product-images';
import { REVIEW_MAX_LENGTH, REVIEW_MAX_TAGS, REVIEW_TAGS, toggleTag, validateReview } from '../../services/reviews';
import { theme } from '../../theme/theme';

type Loaded = { item: ReviewableItem | null; existing: ProductReview | null; error: string | null };

/** Write or edit the customer's review of one product they received. ?productId= */
export default function WriteReviewScreen() {
  const router = useRouter();
  const productId = firstParam(useLocalSearchParams().productId);
  const { user, initializing } = useAuth();
  const catalog = useCatalog();
  const [loaded, setLoaded] = useState<(Loaded & { key: string }) | null>(null);
  const key = (user?.id ?? '') + ':' + productId;

  useEffect(() => {
    const owner = user?.id;
    if (!owner || !productId) return;
    let active = true;
    Promise.all([getMyReviewableItems(), getMyReview(productId, owner)])
      .then(([items, existing]) => { if (active) setLoaded({ key: owner + ':' + productId, item: items.find(i => i.product_id === productId) ?? null, existing, error: null }); })
      .catch(e => { if (active) setLoaded({ key: owner + ':' + productId, item: null, existing: null, error: friendlyMessage(e) }); });
    return () => { active = false; };
  }, [user?.id, productId]);

  const header = <Stack.Screen options={{ header: () => <TitleHeader title="Đánh giá sản phẩm" /> }} />;
  const current = loaded?.key === key ? loaded : null;
  if (initializing || (user && !current)) return <View style={[styles.page, styles.center]}>{header}<ActivityIndicator color={theme.colors.primary} /></View>;
  if (!user) return <View style={styles.page}>{header}
    <DestinationState icon="star-outline" title="Đăng nhập để đánh giá" description="Bạn đánh giá được các sản phẩm đã nhận hàng."
      actionLabel="Đăng nhập" onAction={() => router.push(loginTarget({ pathname: '/account' }) as never)} /></View>;
  if (current?.error) return <View style={styles.page}>{header}
    <DestinationState icon="cloud-offline-outline" title="Chưa tải được" description={current.error} actionLabel="Quay lại" onAction={() => router.back()} /></View>;
  if (!current?.item) return <View style={styles.page}>{header}
    <DestinationState icon="bag-check-outline" title="Chưa thể đánh giá" description="Bạn chỉ đánh giá được sản phẩm đã nhận hàng (đơn ở trạng thái Đã nhận hàng hoặc Đã giao)."
      actionLabel="Xem đơn hàng" onAction={() => router.navigate('/orders')} /></View>;

  const product = catalog.data?.products.find(p => p.id === productId);
  return <View style={styles.page}>{header}
    <ReviewForm key={current.existing?.id ?? 'new'} item={current.item} existing={current.existing}
      picture={product ? { ...product, imageUrl: imageForColorCode(product, current.item.color_code) } : { name: current.item.product_name, category: current.item.product_name }}
      onDone={() => router.back()} />
  </View>;
}

function ReviewForm({ item, existing, picture, onDone }: {
  item: ReviewableItem; existing: ProductReview | null; picture: Parameters<typeof ProductPicture>[0]['product']; onDone: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [rating, setRating] = useState(existing?.rating ?? 0);
  const [content, setContent] = useState(existing?.content ?? '');
  const [tags, setTags] = useState<string[]>(existing?.tags ?? []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const problem = validateReview(rating, content, tags);

  async function save() {
    if (problem) { setError(problem); return; }
    setSaving(true); setError(null);
    try {
      await submitProductReview(item.product_id, rating, content.trim() || undefined, tags);
      notify(existing ? 'Đã cập nhật đánh giá' : 'Cảm ơn bạn đã đánh giá!');
      onDone();
    } catch (e) { setError(friendlyMessage(e)); }
    finally { setSaving(false); }
  }
  async function remove() {
    if (!(await confirmAction('Xóa đánh giá', 'Đánh giá của bạn sẽ bị xóa khỏi sản phẩm này.', 'Xóa', true))) return;
    setSaving(true);
    try { await deleteMyReview(item.product_id); notify('Đã xóa đánh giá'); onDone(); }
    catch (e) { setError(friendlyMessage(e)); }
    finally { setSaving(false); }
  }

  return <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 100 + insets.bottom }]} keyboardShouldPersistTaps="handled">
      <Card style={styles.product}>
        <ProductPicture product={picture} style={styles.picture} />
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={styles.name} numberOfLines={2}>{item.product_name}</Text>
          <Text style={styles.meta}>Phân loại: {item.variant_label}</Text>
          <Text style={styles.meta}>Đơn {item.order_code}</Text>
        </View>
      </Card>
      <Card style={{ paddingVertical: 18 }}>
        <Text style={styles.question}>Bạn thấy sản phẩm thế nào?</Text>
        <StarInput value={rating} onChange={value => { setRating(value); setError(null); }} />
      </Card>
      <Card>
        <Text style={styles.label}>Điều bạn thích (tối đa {REVIEW_MAX_TAGS})</Text>
        <View style={styles.tags}>{REVIEW_TAGS.map(tag => <Chip key={tag} label={tag} selected={tags.includes(tag)}
          disabled={!tags.includes(tag) && tags.length >= REVIEW_MAX_TAGS} onPress={() => setTags(current => toggleTag(current, tag))} />)}</View>
        <Input label="Nhận xét (không bắt buộc)" placeholder="Chất liệu, kích cỡ, màu sắc so với ảnh…" multiline value={content}
          maxLength={REVIEW_MAX_LENGTH} onChangeText={value => { setContent(value); setError(null); }}
          hint={`${content.trim().length}/${REVIEW_MAX_LENGTH} ký tự · Đánh giá hiện công khai với tên đã được ẩn bớt.`} />
      </Card>
      {!!error && <Notice tone="danger">{error}</Notice>}
      {existing && <Pressable accessibilityRole="button" disabled={saving} onPress={() => { void remove(); }} style={styles.delete}>
        <Text style={styles.deleteText}>Xóa đánh giá</Text>
      </Pressable>}
    </ScrollView>
    <View style={[styles.bottom, { paddingBottom: Math.max(insets.bottom, 10) }]}>
      <Button title={existing ? 'Cập nhật đánh giá' : 'Gửi đánh giá'} icon="send" loading={saving} disabled={saving || !rating} onPress={() => { void save(); }} />
    </View>
  </KeyboardAvoidingView>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: theme.colors.background },
  center: { alignItems: 'center', justifyContent: 'center' },
  content: { padding: 12, gap: 10 },
  product: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  picture: { width: 64, height: 64, borderRadius: theme.radius.md },
  name: { fontSize: 14, fontWeight: '600', color: theme.colors.ink },
  meta: { fontSize: 12, color: theme.colors.muted },
  question: { fontSize: 15, fontWeight: '700', color: theme.colors.ink, textAlign: 'center', marginBottom: 6 },
  label: { fontSize: 13, fontWeight: '600', color: theme.colors.text },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  delete: { alignSelf: 'center', padding: 10 },
  deleteText: { color: theme.colors.danger, fontWeight: '700', fontSize: 13 },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 12, paddingTop: 10, backgroundColor: theme.colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border },
});

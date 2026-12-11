import { useCallback, useState } from 'react';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { friendlyMessage } from '../../api/errors';
import { getMyReviewableItems } from '../../api/reviewApi';
import type { ReviewableItem } from '../../api/types';
import { DestinationState } from '../../components/navigation/DestinationState';
import { TitleHeader } from '../../components/navigation/TitleHeader';
import { Stars } from '../../components/reviews/ReviewParts';
import { Button } from '../../components/shop/Button';
import { ProductPicture } from '../../components/shop/ProductPicture';
import { Chip } from '../../components/ui/primitives';
import { Text } from '../../components/ui/Text';
import { useAuth } from '../../context/AuthContext';
import { useCatalog } from '../../features/catalog/useCatalog';
import { imageForColorCode } from '../../services/product-images';
import { theme } from '../../theme/theme';

/** Products the customer received: waiting for a review first, then the ones already reviewed. */
export default function MyReviewsScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const catalog = useCatalog();
  const [tab, setTab] = useState<'pending' | 'done'>('pending');
  const [state, setState] = useState<{ owner: string; items: ReviewableItem[]; error: string | null } | null>(null);

  useFocusEffect(useCallback(() => {
    const owner = user?.id;
    if (!owner) return;
    let active = true;
    getMyReviewableItems().then(items => { if (active) setState({ owner, items, error: null }); })
      .catch(e => { if (active) setState({ owner, items: [], error: friendlyMessage(e) }); });
    return () => { active = false; };
  }, [user?.id]));

  const current = state?.owner === user?.id ? state : null;
  const pending = current?.items.filter(i => !i.review_id) ?? [];
  const done = current?.items.filter(i => i.review_id) ?? [];
  const list = tab === 'pending' ? pending : done;
  const open = (item: ReviewableItem) => router.push({ pathname: '/reviews/write', params: { productId: item.product_id } } as any);

  return <View style={styles.page}>
    <Stack.Screen options={{ header: () => <TitleHeader title="Đánh giá của tôi" /> }} />
    {!user ? <DestinationState icon="star-outline" title="Đăng nhập để xem" description="Đánh giá các sản phẩm bạn đã nhận." />
      : <>
        <View style={styles.tabs}>
          <Chip label={`Chờ đánh giá (${pending.length})`} selected={tab === 'pending'} onPress={() => setTab('pending')} />
          <Chip label={`Đã đánh giá (${done.length})`} selected={tab === 'done'} onPress={() => setTab('done')} />
        </View>
        <ScrollView contentContainerStyle={styles.content}>
          {!current ? <ActivityIndicator color={theme.colors.primary} style={{ marginTop: 32 }} />
            : current.error ? <DestinationState icon="cloud-offline-outline" title="Chưa tải được" description={current.error} />
            : !list.length ? <DestinationState icon={tab === 'pending' ? 'checkmark-done-outline' : 'star-outline'}
              title={tab === 'pending' ? 'Không có sản phẩm chờ đánh giá' : 'Bạn chưa đánh giá sản phẩm nào'}
              description="Sản phẩm xuất hiện ở đây sau khi đơn chuyển sang Đã nhận hàng hoặc Đã giao." />
            : list.map(item => {
              const product = catalog.data?.products.find(p => p.id === item.product_id);
              return <Pressable key={item.product_id} accessibilityRole="button" onPress={() => open(item)} style={styles.row}>
                <ProductPicture product={product ? { ...product, imageUrl: imageForColorCode(product, item.color_code) } : { name: item.product_name, category: item.product_name }}
                  style={styles.picture} />
                <View style={{ flex: 1, gap: 3 }}>
                  <Text style={styles.name} numberOfLines={2}>{item.product_name}</Text>
                  <Text style={styles.meta}>{item.variant_label} · Đơn {item.order_code}</Text>
                  {item.rating ? <Stars value={item.rating} size={13} /> : null}
                </View>
                {item.review_id ? <Text style={styles.edit}>Sửa</Text>
                  : <Button title="Đánh giá" size="sm" onPress={() => open(item)} />}
              </Pressable>;
            })}
        </ScrollView>
      </>}
  </View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: theme.colors.background },
  tabs: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: theme.colors.surface },
  content: { padding: 12, gap: 8, paddingBottom: 32 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: theme.radius.lg, backgroundColor: theme.colors.surface },
  picture: { width: 60, height: 60, borderRadius: theme.radius.md },
  name: { fontSize: 14, fontWeight: '600', color: theme.colors.ink },
  meta: { fontSize: 12, color: theme.colors.muted },
  edit: { fontSize: 13, fontWeight: '700', color: theme.colors.primary },
});

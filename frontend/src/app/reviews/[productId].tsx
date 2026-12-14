import { useCallback, useState } from 'react';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { friendlyMessage } from '../../api/errors';
import { getProductReviews, getRatingSummary } from '../../api/reviewApi';
import type { ProductReview, RatingSummary } from '../../api/types';
import { DestinationState } from '../../components/navigation/DestinationState';
import { TitleHeader } from '../../components/navigation/TitleHeader';
import { RatingOverview, ReviewItem } from '../../components/reviews/ReviewParts';
import { Card, Chip } from '../../components/ui/primitives';
import { Text } from '../../components/ui/Text';
import { useAuth } from '../../context/AuthContext';
import { useCatalog } from '../../features/catalog/useCatalog';
import { firstParam } from '../../navigation/routes';
import { theme } from '../../theme/theme';

type Filter = 'all' | 'content' | 1 | 2 | 3 | 4 | 5;

/** Every review of one product, with filters. The signed-in customer's own review is pinned first. */
export default function ProductReviewsScreen() {
  const router = useRouter();
  const productId = firstParam(useLocalSearchParams().productId);
  const { user } = useAuth();
  const catalog = useCatalog();
  const [filter, setFilter] = useState<Filter>('all');
  const [state, setState] = useState<{ key: string; summary: RatingSummary | null; reviews: ProductReview[]; error: string | null } | null>(null);
  const key = productId + ':' + filter;

  useFocusEffect(useCallback(() => {
    if (!productId) return;
    let active = true;
    const k = productId + ':' + filter;
    Promise.all([getRatingSummary(productId), getProductReviews(productId, {
      rating: typeof filter === 'number' ? filter : undefined, withContent: filter === 'content', limit: 100 })])
      .then(([summary, reviews]) => { if (active) setState({ key: k, summary, reviews, error: null }); })
      .catch(e => { if (active) setState({ key: k, summary: null, reviews: [], error: friendlyMessage(e) }); });
    return () => { active = false; };
  }, [productId, filter]));

  const product = catalog.data?.products.find(p => p.id === productId);
  const current = state?.key === key ? state : null;
  const mine = current?.reviews.find(r => r.user_id && r.user_id === user?.id);
  const others = current?.reviews.filter(r => r !== mine) ?? [];
  const filters: { key: Filter; label: string }[] = [
    { key: 'all', label: 'Tất cả' }, { key: 'content', label: 'Có nhận xét' },
    ...[5, 4, 3, 2, 1].map(star => ({ key: star as Filter, label: star + ' ★' })),
  ];

  return <View style={styles.page}>
    <Stack.Screen options={{ header: () => <TitleHeader title="Đánh giá" subtitle={product?.name} /> }} />
    <ScrollView contentContainerStyle={styles.content}>
      <Card><RatingOverview summary={current?.summary ?? state?.summary ?? null} /></Card>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
        {filters.map(item => <Chip key={String(item.key)} label={item.label} selected={filter === item.key} onPress={() => setFilter(item.key)} />)}
      </ScrollView>
      <Card style={{ paddingTop: 2 }}>
        {!current ? <ActivityIndicator color={theme.colors.primary} style={{ marginVertical: 24 }} />
          : current.error ? <DestinationState icon="cloud-offline-outline" title="Chưa tải được đánh giá" description={current.error} />
          : !current.reviews.length ? <Text style={styles.empty}>Chưa có đánh giá nào{filter === 'all' ? '' : ' trong mục này'}.</Text>
          : <>
            {mine && <ReviewItem review={mine} mine onEdit={() => router.push({ pathname: '/reviews/write', params: { productId } } as any)} />}
            {others.map(review => <ReviewItem key={review.id} review={review} />)}
          </>}
      </Card>
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: theme.colors.background },
  content: { padding: 12, gap: 10, paddingBottom: 32 },
  filters: { gap: 8, paddingRight: 8 },
  empty: { textAlign: 'center', color: theme.colors.muted, paddingVertical: 24 },
});

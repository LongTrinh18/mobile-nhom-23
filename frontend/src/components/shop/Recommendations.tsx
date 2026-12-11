import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { getBasketRecommendations } from '../../api/catalogApi';
import { recommendProducts, type RecommendationRule } from '../../services/recommendations';
import { theme } from '../../theme/theme';
import type { Catalog } from '../../types/shop';
import { Text } from '../ui/Text';
import { ProductCard } from './ProductCard';

export function Recommendations({ catalog, productIds, cart = false }: {
  catalog: Catalog; productIds: string[]; cart?: boolean;
}) {
  const contextKey = JSON.stringify([...new Set(productIds)].sort());
  const [state, setState] = useState<{ key: string; rules: RecommendationRule[] } | null>(null);
  useEffect(() => {
    if (catalog.source !== 'supabase' || contextKey === '[]') return;
    let active = true;
    getBasketRecommendations(JSON.parse(contextKey) as string[]).then(rules => {
      if (active) setState({ key: contextKey, rules });
    }).catch(() => {
      if (active) setState({ key: contextKey, rules: [] });
    });
    return () => { active = false; };
  }, [contextKey, catalog.source]);

  const result = recommendProducts(catalog, productIds, state?.key === contextKey ? state.rules : []);
  if (!result.products.length) return null;
  return <View style={styles.section}>
    <Text accessibilityRole="header" style={styles.title}>
      {cart ? 'Mua kèm để đủ bộ' : result.source === 'apriori' ? 'Thường được mua cùng' : 'Gợi ý phối cùng'}
    </Text>
    <Text style={styles.hint}>{result.source === 'apriori'
      ? 'Gợi ý từ những đơn hàng đã được nhận.' : 'Khám phá thêm các sản phẩm còn hàng.'}</Text>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.list}>
      {result.products.map(product => <ProductCard key={product.id} product={product} width={160} />)}
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  section: { padding: 12, gap: 8, borderRadius: theme.radius.lg, backgroundColor: theme.colors.surface },
  title: { fontSize: 17, fontWeight: '700', color: theme.colors.ink },
  hint: { fontSize: 12, lineHeight: 17, color: theme.colors.muted },
  list: { gap: 12, paddingVertical: 4 },
});

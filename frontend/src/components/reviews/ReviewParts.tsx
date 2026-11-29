import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, View } from 'react-native';
import type { ProductReview, RatingSummary } from '../../api/types';
import { distribution, formatRating, maskReviewerName, ratingLabel, starSlots } from '../../services/reviews';
import { theme } from '../../theme/theme';
import { Text } from '../ui/Text';

const STAR = '#F5A524';

/** Read-only stars (supports halves for averages). */
export function Stars({ value, size = 14 }: { value: number; size?: number }) {
  return <View accessible accessibilityLabel={`${formatRating(value)} trên 5 sao`} style={styles.stars}>
    {starSlots(value).map((slot, i) => <Ionicons key={i} size={size} color={slot === 'empty' ? theme.colors.borderStrong : STAR}
      name={slot === 'full' ? 'star' : slot === 'half' ? 'star-half' : 'star-outline'} />)}
  </View>;
}

/** Tap to choose 1–5 stars. */
export function StarInput({ value, onChange, size = 38 }: { value: number; onChange: (rating: number) => void; size?: number }) {
  return <View style={{ alignItems: 'center', gap: 6 }}>
    <View accessibilityRole="adjustable" accessibilityLabel={`Chọn số sao, đang chọn ${value || 0}`} style={[styles.stars, { gap: 8 }]}>
      {[1, 2, 3, 4, 5].map(star => <Pressable key={star} accessibilityRole="button" accessibilityLabel={star + ' sao'} hitSlop={4}
        onPress={() => onChange(star)} style={({ pressed }) => pressed && { transform: [{ scale: 0.9 }] }}>
        <Ionicons name={star <= value ? 'star' : 'star-outline'} size={size} color={star <= value ? STAR : theme.colors.borderStrong} />
      </Pressable>)}
    </View>
    <Text style={styles.inputLabel}>{value ? ratingLabel(value) : 'Chạm để chọn số sao'}</Text>
  </View>;
}

/** Big average + 5→1 distribution bars. */
export function RatingOverview({ summary }: { summary: RatingSummary | null }) {
  const avg = Number(summary?.rating_avg ?? 0);
  return <View style={styles.overview}>
    <View style={styles.overviewLeft}>
      <Text style={styles.avg}>{formatRating(summary ? avg : null)}</Text>
      <Stars value={avg} size={13} />
      <Text style={styles.count}>{summary?.review_count ?? 0} đánh giá</Text>
    </View>
    <View style={styles.bars}>
      {distribution(summary).map(row => <View key={row.star} style={styles.barRow}>
        <Text style={styles.barStar}>{row.star}</Text>
        <Ionicons name="star" size={10} color={STAR} />
        <View style={styles.barTrack}><View style={[styles.barFill, { width: `${row.percent}%` }]} /></View>
        <Text style={styles.barCount}>{row.count}</Text>
      </View>)}
    </View>
  </View>;
}

function dateLabel(iso: string) {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

/** One review. `mine` shows the full name and an edit action instead of the masked name. */
export function ReviewItem({ review, mine, onEdit }: { review: ProductReview; mine?: boolean; onEdit?: () => void }) {
  return <View style={styles.review}>
    <View style={styles.reviewHead}>
      <View style={styles.reviewAvatar}><Ionicons name="person" size={14} color="#fff" /></View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.reviewer}>{mine ? 'Đánh giá của bạn' : maskReviewerName(review.reviewer_name)}</Text>
        <Stars value={review.rating} size={12} />
      </View>
      {mine && onEdit && <Pressable accessibilityRole="button" hitSlop={8} onPress={onEdit}><Text style={styles.edit}>Sửa</Text></Pressable>}
    </View>
    {(review.variant_label || review.user_id) && <Text style={styles.reviewMeta}>
      {dateLabel(review.updated_at ?? review.created_at)}{review.variant_label ? ' · Phân loại: ' + review.variant_label : ''}
      {review.user_id ? ' · Đã mua hàng' : ''}
    </Text>}
    {!!review.tags?.length && <View style={styles.tags}>{review.tags.map(tag => <View key={tag} style={styles.tag}>
      <Text style={styles.tagText}>{tag}</Text></View>)}</View>}
    {!!review.content && <Text style={styles.content}>{review.content}</Text>}
    {review.is_hidden && <Text style={styles.hidden}>Đánh giá này đang bị ẩn với người khác.</Text>}
  </View>;
}

const styles = StyleSheet.create({
  stars: { flexDirection: 'row', alignItems: 'center', gap: 1 },
  inputLabel: { fontSize: 14, fontWeight: '700', color: STAR },
  overview: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  overviewLeft: { alignItems: 'center', gap: 3, minWidth: 84 },
  avg: { fontSize: 34, fontWeight: '800', color: theme.colors.ink, lineHeight: 40 },
  count: { fontSize: 12, color: theme.colors.muted },
  bars: { flex: 1, gap: 4 },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  barStar: { width: 10, fontSize: 11, color: theme.colors.muted, textAlign: 'right' },
  barTrack: { flex: 1, height: 6, borderRadius: 3, backgroundColor: theme.colors.soft, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 3, backgroundColor: STAR },
  barCount: { width: 22, fontSize: 11, color: theme.colors.muted, textAlign: 'right' },
  review: { gap: 6, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border },
  reviewHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  reviewAvatar: { width: 28, height: 28, borderRadius: 14, backgroundColor: theme.colors.subtle, alignItems: 'center', justifyContent: 'center' },
  reviewer: { fontSize: 13, fontWeight: '600', color: theme.colors.ink },
  edit: { fontSize: 13, fontWeight: '700', color: theme.colors.primary },
  reviewMeta: { fontSize: 11, color: theme.colors.muted },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tag: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, backgroundColor: theme.colors.soft },
  tagText: { fontSize: 11, color: theme.colors.text },
  content: { fontSize: 14, lineHeight: 20, color: theme.colors.text },
  hidden: { fontSize: 11, color: theme.colors.warning },
});

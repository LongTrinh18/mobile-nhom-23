/** Pure rules for product reviews (database/migrations/12_product_reviews.sql). */
import type { RatingSummary } from '../api/types';

export const REVIEW_MAX_LENGTH = 1000; // = check constraint on product_reviews.content
export const REVIEW_MAX_TAGS = 5;
export const REVIEW_TAGS = ['Đúng size', 'Vải đẹp', 'Đúng màu như ảnh', 'Đáng tiền', 'Đóng gói cẩn thận', 'Giao nhanh', 'Nhân viên nhiệt tình'];

const LABELS = ['', 'Rất tệ', 'Không hài lòng', 'Bình thường', 'Hài lòng', 'Tuyệt vời'];
export const ratingLabel = (rating: number) => LABELS[Math.round(rating)] ?? '';

/** Public name: "Nguyễn Văn An" → "Nguyễn A.", "admin" → "a***n". */
export function maskReviewerName(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return 'Khách hàng';
  if (words.length === 1) {
    const w = words[0];
    return w.length <= 2 ? w.charAt(0) + '*' : w.charAt(0) + '***' + w.charAt(w.length - 1);
  }
  return words[0] + ' ' + words[words.length - 1].charAt(0).toLocaleUpperCase('vi') + '.';
}

/** 5 star slots for an average, rounded to the nearest half star: 4.2 → 4 full + 1 empty, 4.3 → 4 full + 1 half. */
export function starSlots(value: number): ('full' | 'half' | 'empty')[] {
  const halves = Math.round(Math.max(0, Math.min(5, value)) * 2);
  return [1, 2, 3, 4, 5].map(i => halves >= i * 2 ? 'full' : halves === i * 2 - 1 ? 'half' : 'empty');
}

/** Share of each star level, 5★ first, for the distribution bars (0–100). */
export function distribution(summary: Pick<RatingSummary, 'review_count' | 'star_1' | 'star_2' | 'star_3' | 'star_4' | 'star_5'> | null) {
  const total = summary?.review_count ?? 0;
  return [5, 4, 3, 2, 1].map(star => {
    const count = summary ? (summary as unknown as Record<string, number>)['star_' + star] ?? 0 : 0;
    return { star, count, percent: total ? Math.round((count / total) * 100) : 0 };
  });
}

export function validateReview(rating: number, content: string, tags: readonly string[]): string | null {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return 'Vui lòng chọn số sao.';
  if (content.trim().length > REVIEW_MAX_LENGTH) return `Nhận xét tối đa ${REVIEW_MAX_LENGTH} ký tự.`;
  if (tags.length > REVIEW_MAX_TAGS) return `Chọn tối đa ${REVIEW_MAX_TAGS} thẻ.`;
  return null;
}

/** Toggle a quick tag, never more than REVIEW_MAX_TAGS. */
export function toggleTag(tags: readonly string[], tag: string): string[] {
  if (tags.includes(tag)) return tags.filter(t => t !== tag);
  return tags.length >= REVIEW_MAX_TAGS ? [...tags] : [...tags, tag];
}

/** "4,8" — Vietnamese decimal comma. */
export const formatRating = (value: number | string | null | undefined) =>
  value == null || Number.isNaN(Number(value)) ? '–' : Number(value).toFixed(1).replace('.', ',');

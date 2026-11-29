/** Đánh giá sản phẩm (database/migrations/12_product_reviews.sql).
 * Endpoint: /rest/v1/product_reviews, /rest/v1/product_rating_summary (chỉ đọc),
 *           /rest/v1/rpc/get_my_reviewable_items, submit_product_review, delete_my_review, set_review_hidden
 */
import { db } from './client';
import { unwrap } from './errors';
import type { ProductReview, RatingSummary, ReviewableItem } from './types';

export async function getProductReviews(productId: string, options: { rating?: number; withContent?: boolean; limit?: number } = {}): Promise<ProductReview[]> {
  let query = db().from('product_reviews').select('*').eq('product_id', productId)
    .order('created_at', { ascending: false }).limit(options.limit ?? 50);
  if (options.rating) query = query.eq('rating', options.rating);
  if (options.withContent) query = query.not('content', 'is', null);
  return unwrap(await query) as ProductReview[];
}

export async function getRatingSummary(productId: string): Promise<RatingSummary | null> {
  return unwrap(await db().from('product_rating_summary').select('*').eq('product_id', productId).maybeSingle()) as RatingSummary | null;
}

export async function getRatingSummaries(): Promise<RatingSummary[]> {
  return unwrap(await db().from('product_rating_summary').select('*')) as RatingSummary[];
}

/** Sản phẩm đã nhận (đơn completed / delivered), kèm đánh giá của mình nếu đã viết. */
export async function getMyReviewableItems(): Promise<ReviewableItem[]> {
  return unwrap(await db().rpc('get_my_reviewable_items')) as ReviewableItem[];
}

export async function getMyReview(productId: string, userId: string): Promise<ProductReview | null> {
  return unwrap(await db().from('product_reviews').select('*').eq('product_id', productId).eq('user_id', userId).maybeSingle()) as ProductReview | null;
}

/** Viết hoặc sửa đánh giá của mình (mỗi sản phẩm 1 đánh giá). */
export async function submitProductReview(productId: string, rating: number, content?: string, tags: string[] = []): Promise<ProductReview> {
  return unwrap(await db().rpc('submit_product_review', {
    p_product_id: productId, p_rating: rating, p_content: content ?? null, p_tags: tags,
  })) as ProductReview;
}

export async function deleteMyReview(productId: string): Promise<void> {
  unwrap(await db().rpc('delete_my_review', { p_product_id: productId }));
}

/** Admin: ẩn / hiện một đánh giá. */
export async function setReviewHidden(reviewId: string, hidden: boolean): Promise<ProductReview> {
  return unwrap(await db().rpc('set_review_hidden', { p_review_id: reviewId, p_hidden: hidden })) as ProductReview;
}

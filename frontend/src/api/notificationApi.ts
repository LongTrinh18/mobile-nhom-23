/** Thông báo trạng thái đơn hàng (database/migrations/10_notifications.sql).
 * Endpoint: /rest/v1/notifications (chỉ đọc), /rest/v1/rpc/mark_notifications_read, Realtime "notifications"
 */
import type { RealtimeChannel } from '@supabase/supabase-js';
import { db } from './client';
import { unwrap } from './errors';
import type { AppNotification } from './types';

/** Thông báo mới nhất của người đang đăng nhập (RLS tự lọc theo tài khoản). */
export async function getNotifications(limit = 50): Promise<AppNotification[]> {
  return unwrap(await db().from('notifications')
    .select('id, user_id, order_id, kind, status, title, body, read_at, created_at')
    .order('created_at', { ascending: false })
    .limit(limit)) as AppNotification[];
}

/** Đánh dấu đã đọc. Không truyền ids → đánh dấu tất cả. Trả về số thông báo vừa đánh dấu. */
export async function markNotificationsRead(ids?: string[]): Promise<number> {
  return unwrap(await db().rpc('mark_notifications_read', { p_ids: ids?.length ? ids : null })) as number;
}

/**
 * Nghe thông báo mới qua Supabase Realtime (cần file 10 đã bật publication).
 * Trả về hàm hủy đăng ký. Realtime cũng áp dụng RLS: chỉ nhận thông báo của chính mình.
 */
export function subscribeNotifications(userId: string, onInsert: (notification: AppNotification) => void,
  onStatus?: (status: 'SUBSCRIBED' | 'TIMED_OUT' | 'CLOSED' | 'CHANNEL_ERROR') => void): () => void {
  const client = db();
  const channel: RealtimeChannel = client.channel('notifications:' + userId)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: 'user_id=eq.' + userId },
      payload => onInsert(payload.new as AppNotification))
    .subscribe(status => onStatus?.(status));
  return () => { void client.removeChannel(channel); };
}

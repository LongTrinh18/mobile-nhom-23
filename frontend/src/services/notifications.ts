/** Pure helpers for the notifications tab (data comes from database/migrations/10_notifications.sql). */
import type { AppNotification, OrderStatus } from '../api/types';

export const MAX_NOTIFICATIONS = 50;

/** Adds incoming rows (Realtime or a refetch), drops duplicates by id, newest first. */
export function mergeNotifications(current: readonly AppNotification[], incoming: readonly AppNotification[]): AppNotification[] {
  const byId = new Map<string, AppNotification>();
  for (const item of [...current, ...incoming]) {
    const known = byId.get(item.id);
    // keep the local "read" mark if the copy that arrives later is still unread
    byId.set(item.id, known?.read_at && !item.read_at ? { ...item, read_at: known.read_at } : item);
  }
  return [...byId.values()]
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id))
    .slice(0, MAX_NOTIFICATIONS);
}

type Tone = 'info' | 'warning' | 'danger' | 'success' | 'neutral';
export type NotificationLook = { icon: 'receipt-outline' | 'checkmark-circle-outline' | 'storefront-outline' | 'bag-check-outline'
  | 'bicycle-outline' | 'close-circle-outline' | 'alert-circle-outline' | 'time-outline' | 'notifications-outline'; tone: Tone };

export function notificationLook(status: OrderStatus | null | undefined): NotificationLook {
  switch (status) {
    case 'pending': return { icon: 'receipt-outline', tone: 'info' };
    case 'confirmed': return { icon: 'checkmark-circle-outline', tone: 'info' };
    case 'ready_for_pickup': return { icon: 'storefront-outline', tone: 'success' };
    case 'completed':
    case 'delivered': return { icon: 'bag-check-outline', tone: 'success' };
    case 'shipping': return { icon: 'bicycle-outline', tone: 'info' };
    case 'delivery_failed': return { icon: 'alert-circle-outline', tone: 'danger' };
    case 'cancelled': return { icon: 'close-circle-outline', tone: 'neutral' };
    case 'expired': return { icon: 'time-outline', tone: 'danger' };
    default: return { icon: 'notifications-outline', tone: 'neutral' };
  }
}

const pad = (n: number) => String(n).padStart(2, '0');

/** "Vừa xong", "5 phút trước", "3 giờ trước", "Hôm qua 14:05", "12/11/2026" (device time zone). */
export function relativeTime(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  const seconds = Math.floor((now.getTime() - date.getTime()) / 1000);
  if (!Number.isFinite(seconds)) return '';
  if (seconds < 60) return 'Vừa xong';
  if (seconds < 3600) return Math.floor(seconds / 60) + ' phút trước';
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (date.getTime() >= startOfToday) return Math.floor(seconds / 3600) + ' giờ trước';
  if (date.getTime() >= startOfToday - 86400000) return `Hôm qua ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
}

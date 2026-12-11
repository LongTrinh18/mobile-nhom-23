import type { AdminOrderIntent } from '../types/admin';
import type { OrderStatus } from '../api/types';
import { uuidv4 } from '../lib/uuid';
export const fulfillmentLabels = { pickup: 'Nhận tại cửa hàng', delivery: 'Giao tận nơi' };
export const orderActionLabels: Partial<Record<OrderStatus, string>> = {
  confirmed: 'Xác nhận đơn', ready_for_pickup: 'Chuẩn bị xong hàng', completed: 'Hoàn tất nhận hàng',
  shipping: 'Bắt đầu giao hàng', delivered: 'Xác nhận giao thành công', delivery_failed: 'Ghi nhận giao thất bại', cancelled: 'Hủy đơn',
};
export const reasonRequired = (status: string) => status === 'cancelled' || status === 'delivery_failed';
export function createOrderIntent(orderId: string, expectedStatus: OrderStatus, targetStatus: OrderStatus, reason: string): AdminOrderIntent {
  const normalized = reason.trim();
  if (normalized.length > 1000 || (reasonRequired(targetStatus) && normalized.length < 3))
    throw new Error('Nhập lý do từ 3 đến 1000 ký tự cho thao tác hủy hoặc giao thất bại.');
  return { orderId, expectedStatus, targetStatus, requestId: uuidv4(), reason: normalized || null };
}
export function orderFailureKind(error: unknown): 'reload' | 'permission' | 'retry' {
  const message = String(error);
  if (/FORBIDDEN|NOT_AUTHENTICATED|ORDER_NOT_FOUND|JWT|permission denied/.test(message)) return 'permission';
  if (/ORDER_CONFLICT|REQUEST_CONFLICT|INVALID_TRANSITION|INVALID_REQUEST|ORDER_WORKFLOW_NOT_CONFIGURED/.test(message)) return 'reload';
  return 'retry';
}
export function orderDate(value: string | null | undefined): string {
  if (!value || Number.isNaN(new Date(value).getTime())) return '—';
  return new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit',
    year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

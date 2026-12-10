import { uuidv4 } from '../lib/uuid';
import type { ReceiptIntent } from '../types/stock-receipts';

export const receiptLabels = { draft: 'Chờ xác nhận', confirmed: 'Đã nhập kho' };
export function createReceiptIntent(branchId: string | null, items: { variant_id: string; quantity: string }[], note: string): ReceiptIntent {
  if (!branchId) throw new Error('Chọn một chi nhánh để lập phiếu.');
  if (!items.length || items.length > 100) throw new Error('Phiếu cần từ 1 đến 100 SKU.');
  if (note.trim().length > 1000) throw new Error('Ghi chú tối đa 1000 ký tự.');
  const seen = new Set<string>();
  const normalized = items.map(item => {
    const value = item.quantity.trim(), quantity = Number(value);
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 2147483647)
      throw new Error('Số lượng mỗi SKU phải là số nguyên dương, tối đa 2.147.483.647.');
    if (!item.variant_id || seen.has(item.variant_id)) throw new Error('SKU không hợp lệ hoặc bị trùng.');
    seen.add(item.variant_id);
    return { variant_id: item.variant_id, quantity };
  }).sort((a, b) => a.variant_id.localeCompare(b.variant_id));
  return { branchId, items: normalized, note: note.trim() || null, requestId: uuidv4() };
}

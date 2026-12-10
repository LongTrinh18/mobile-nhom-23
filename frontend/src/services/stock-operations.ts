import { uuidv4 } from '../lib/uuid';
import type { OperationIntent, StockOperationKind } from '../types/stock-operations';

export const operationKindLabels = { issue: 'Xuất kho', adjustment: 'Điều chỉnh tồn' };
export const operationStatusLabels = { draft: 'Chờ xác nhận', confirmed: 'Đã xác nhận' };
export const signedQuantity = (value: number) => (value > 0 ? '+' : '') + value.toLocaleString('vi-VN');
export function createOperationIntent(branchId: string | null, kind: StockOperationKind, items: { variant_id: string; quantity: string }[], reason: string): OperationIntent {
  if (!branchId) throw new Error('Chọn chi nhánh để lập phiếu.');
  if (!['issue', 'adjustment'].includes(kind)) throw new Error('Chọn loại phiếu hợp lệ.');
  if (reason.trim().length < 3 || reason.trim().length > 1000) throw new Error('Nhập lý do từ 3 đến 1000 ký tự.');
  if (!items.length || items.length > 100) throw new Error('Phiếu cần từ 1 đến 100 SKU.');
  const seen = new Set<string>();
  const normalized = items.map(item => {
    const text = item.quantity.trim(), value = Number(text);
    if (!(kind === 'issue' ? /^\d+$/ : /^[+-]?\d+$/).test(text) || !Number.isSafeInteger(value) ||
      value === 0 || Math.abs(value) > 2147483647 || (kind === 'issue' && value < 1))
      throw new Error(kind === 'issue' ? 'Số lượng xuất phải là số nguyên dương, tối đa 2.147.483.647.' : 'Nhập số nguyên tăng (+) hoặc giảm (−), khác 0; tối đa 2.147.483.647.');
    if (!item.variant_id || seen.has(item.variant_id)) throw new Error('SKU không hợp lệ hoặc bị trùng.');
    seen.add(item.variant_id);
    return { variant_id: item.variant_id, delta: kind === 'issue' ? -value : value };
  }).sort((a, b) => a.variant_id.localeCompare(b.variant_id));
  return { branchId, kind, items: normalized, reason: reason.trim(), requestId: uuidv4() };
}

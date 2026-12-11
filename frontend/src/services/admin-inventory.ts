import type { AdminInventoryRow } from '../types/admin';

export const inventoryStockOptions = [
  { value: 'all', label: 'Tất cả mức tồn' },
  { value: 'available', label: 'Có thể bán > 0' },
  { value: 'unavailable', label: 'Có thể bán = 0' },
  { value: 'reserved', label: 'Đang giữ > 0' },
  { value: 'not_stocked', label: 'Chưa nhập kho' },
];
export const inventorySaleOptions = [
  { value: 'all', label: 'Tất cả trạng thái' },
  { value: 'selling', label: 'Đang kinh doanh' },
  { value: 'stopped', label: 'Ngừng kinh doanh / chi nhánh đóng' },
];
export function inventoryStatus(row: AdminInventoryRow): { label: string; color: string; background: string } {
  if (!row.branch_is_active) return { label: 'Chi nhánh đóng', color: '#8D5261', background: '#FFF0F2' };
  if (!row.product_is_active || !row.variant_is_active) return { label: 'Ngừng kinh doanh', color: '#8D5261', background: '#FFF0F2' };
  if (!row.has_inventory) return { label: 'Chưa nhập kho', color: '#63718A', background: '#EEF2F8' };
  if (row.sellable_quantity === 0 && row.reserved_quantity > 0) return { label: 'Đã giữ hết', color: '#9D6511', background: '#FFF3DF' };
  if (row.sellable_quantity === 0) return { label: 'Hết hàng', color: '#B32642', background: '#FFF0F2' };
  return { label: 'Còn hàng', color: '#176644', background: '#E5F7EE' };
}
export const inventoryNumber = (value: number) => value.toLocaleString('vi-VN');

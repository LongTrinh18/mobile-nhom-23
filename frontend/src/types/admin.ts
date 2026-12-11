import type { OrderStatus } from '../api/types';

export type AdminBranch = { id: string; code: string; name: string; is_active: boolean };
export type AdminContext = {
  user_id: string; full_name: string; role: 'admin' | 'manager'; branch_id: string | null;
  branches: AdminBranch[];
};
export type AdminDashboard = {
  order_count: number; pending_count: number; completed_count: number;
  completed_value: number; branch_count: number; available_units: number;
};
export type AdminOrderRow = {
  id: string; order_code: string; branch_id: string; branch_name: string;
  customer_name: string; customer_phone: string; branch_code: string; payment_status: string;
  status: OrderStatus; fulfillment_type: 'pickup' | 'delivery'; total_amount: number; created_at: string;
};
export type AdminOrderDetail = AdminOrderRow & {
  customer_phone: string; delivery_address: string | null; subtotal_amount: number;
  discount_amount: number; shipping_fee: number; payment_method: string; payment_status: string;
  note: string | null; pickup_deadline: string | null; shipped_at: string | null; completed_at: string | null;
  branch_address: string; branch_phone: string | null; allowed_transitions: OrderStatus[]; history: AdminOrderHistoryEntry[];
  items: { id: string; product_name: string; sku: string; color: string; size: string; quantity: number; unit_price: number }[];
};
export type AdminOrderHistoryEntry = {
  id: string; from_status: OrderStatus | null; to_status: OrderStatus; actor_name: string;
  actor_role: 'admin' | 'manager' | 'customer' | 'system'; reason: string | null;
  source: 'created' | 'user' | 'system' | 'baseline'; created_at: string;
};
export type AdminOrderIntent = { orderId: string; expectedStatus: OrderStatus; targetStatus: OrderStatus; requestId: string; reason: string | null };
export type AdminOrderTransition = { order: AdminOrderDetail; repeated: boolean };

export type AdminInventoryRow = {
  branch_id: string; branch_name: string; variant_id: string; sku: string; product_name: string;
  color_name: string; size: string; quantity: number; reserved_quantity: number; available_quantity: number;
  branch_code: string; product_id: string; product_code: string; color_code: string;
  branch_is_active: boolean; product_is_active: boolean; variant_is_active: boolean; sales_enabled: boolean;
  sellable_quantity: number; has_inventory: boolean; inventory_updated_at: string | null;
};
export type AdminPage<T> = { total: number; items: T[] };
export type InventoryStockFilter = 'all' | 'available' | 'unavailable' | 'reserved' | 'not_stocked';
export type InventorySaleFilter = 'all' | 'selling' | 'stopped';
export type AdminInventoryPage = AdminPage<AdminInventoryRow> & {
  totals: { quantity: number; reserved_quantity: number; sellable_quantity: number };
  generated_at: string;
};

export type ReceivingSku = { variant_id: string; sku: string; product_name: string; color_name: string; size: string };
export type ReceiptItem = ReceivingSku & { id: string; quantity: number };
export type StockReceiptRow = {
  id: string; receipt_code: string; branch_id: string; branch_name: string; branch_code: string;
  status: 'draft' | 'confirmed'; note: string | null;
  created_by_name: string; created_by_role: 'admin' | 'manager'; created_at: string;
  confirmed_by_name: string | null; confirmed_by_role: 'admin' | 'manager' | null; confirmed_at: string | null;
  item_count: number; total_quantity: number;
};
export type StockReceipt = Omit<StockReceiptRow, 'item_count' | 'total_quantity'> & { items: ReceiptItem[] };
export type ReceiptIntent = { branchId: string; requestId: string; note: string | null; items: { variant_id: string; quantity: number }[] };
export type ReceiptResult = { receipt: StockReceipt; repeated: boolean };

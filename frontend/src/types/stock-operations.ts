export type StockOperationKind = 'issue' | 'adjustment';
export type OperationSku = {
  variant_id: string; sku: string; product_name: string; color_name: string; size: string;
  quantity: number; reserved_quantity: number; available_to_issue: number; sales_enabled: boolean;
};
export type StockOperationRow = {
  id: string; operation_code: string; branch_id: string; branch_name: string; branch_code: string;
  kind: StockOperationKind; status: 'draft' | 'confirmed'; reason: string;
  created_by_name: string; created_by_role: 'admin' | 'manager'; created_at: string;
  confirmed_by_name: string | null; confirmed_by_role: 'admin' | 'manager' | null; confirmed_at: string | null;
  item_count: number; total_delta: number;
};
export type StockOperationItem = {
  id: string; variant_id: string; sku: string; product_name: string; color_name: string; size: string;
  delta: number; quantity_before: number | null; quantity_after: number | null; reserved_at_confirmation: number | null;
};
export type StockOperation = Omit<StockOperationRow, 'item_count' | 'total_delta'> & { items: StockOperationItem[] };
export type OperationIntent = { branchId: string; kind: StockOperationKind; requestId: string; reason: string; items: { variant_id: string; delta: number }[] };
export type OperationResult = { document: StockOperation; repeated: boolean };

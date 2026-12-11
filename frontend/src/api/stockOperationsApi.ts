import { db } from './client';
import { unwrap } from './errors';
import type { AdminPage } from '../types/admin';
import type { OperationIntent, OperationResult, OperationSku, StockOperation, StockOperationRow } from '../types/stock-operations';

export async function getStockOperations(input: { branchId: string | null; search: string; status: string; kind: string; offset: number }): Promise<AdminPage<StockOperationRow>> {
  return unwrap(await db().rpc('get_stock_operations', { p_branch_id: input.branchId, p_search: input.search || null,
    p_status: input.status === 'all' ? null : input.status, p_kind: input.kind === 'all' ? null : input.kind, p_offset: input.offset, p_limit: 25 })) as AdminPage<StockOperationRow>;
}
export async function getStockOperation(id: string): Promise<StockOperation> {
  return unwrap(await db().rpc('get_stock_operation', { p_operation_id: id })) as StockOperation;
}
export async function searchOperationSkus(branchId: string, search: string): Promise<OperationSku[]> {
  return unwrap(await db().rpc('search_stock_operation_skus', { p_branch_id: branchId, p_search: search })) as OperationSku[];
}
export async function createStockOperation(intent: OperationIntent): Promise<OperationResult> {
  return unwrap(await db().rpc('create_stock_operation', { p_branch_id: intent.branchId, p_kind: intent.kind, p_items: intent.items,
    p_request_id: intent.requestId, p_reason: intent.reason })) as OperationResult;
}
export async function confirmStockOperation(id: string): Promise<OperationResult> {
  return unwrap(await db().rpc('confirm_stock_operation', { p_operation_id: id })) as OperationResult;
}

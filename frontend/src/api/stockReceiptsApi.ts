import { db } from './client';
import { unwrap } from './errors';
import type { AdminPage } from '../types/admin';
import type { ReceiptIntent, ReceiptResult, ReceivingSku, StockReceipt, StockReceiptRow } from '../types/stock-receipts';

export async function getStockReceipts(input: { branchId: string | null; search: string; status: string; offset: number }): Promise<AdminPage<StockReceiptRow>> {
  return unwrap(await db().rpc('get_stock_receipts', { p_branch_id: input.branchId, p_search: input.search || null,
    p_status: input.status === 'all' ? null : input.status, p_offset: input.offset, p_limit: 25 })) as AdminPage<StockReceiptRow>;
}
export async function getStockReceipt(id: string): Promise<StockReceipt> {
  return unwrap(await db().rpc('get_stock_receipt', { p_receipt_id: id })) as StockReceipt;
}
export async function searchReceivingSkus(branchId: string, search: string): Promise<ReceivingSku[]> {
  return unwrap(await db().rpc('search_receiving_skus', { p_branch_id: branchId, p_search: search })) as ReceivingSku[];
}
export async function createStockReceipt(intent: ReceiptIntent): Promise<ReceiptResult> {
  return unwrap(await db().rpc('create_stock_receipt', { p_branch_id: intent.branchId, p_items: intent.items,
    p_request_id: intent.requestId, p_note: intent.note })) as ReceiptResult;
}
export async function confirmStockReceipt(id: string): Promise<ReceiptResult> {
  return unwrap(await db().rpc('confirm_stock_receipt', { p_receipt_id: id })) as ReceiptResult;
}

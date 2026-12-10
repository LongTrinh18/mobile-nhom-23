import { db } from './client';
import { unwrap } from './errors';
import { validateOrderPrintDocument } from '../services/order-documents';
import type { OrderDocumentType, OrderPrintDocument } from '../types/order-documents';

export async function getOrderPrintDocument(orderId: string, type: OrderDocumentType): Promise<OrderPrintDocument> {
  return validateOrderPrintDocument(unwrap(await db().rpc('get_order_print_document', { p_order_id: orderId, p_document_type: type })));
}

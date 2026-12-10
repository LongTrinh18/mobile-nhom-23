import type { OrderStatus } from '../api/types';
export type OrderDocumentType = 'sale' | 'receipt';
export type OrderPrintDocument = {
  document_type: OrderDocumentType; document_code: string; generated_at: string; currency: 'VND';
  order_id: string; order_code: string; created_at: string; completed_at: string | null;
  status: OrderStatus; branch_code: string; branch_name: string; branch_address: string; branch_phone: string | null;
  customer_name: string; customer_phone: string; fulfillment_type: 'pickup' | 'delivery'; delivery_address: string | null;
  pickup_deadline: string | null; payment_method: 'cod'; payment_status: 'paid' | 'unpaid';
  subtotal_amount: number; discount_amount: number; shipping_fee: number; total_amount: number; voucher_code: string | null;
  items: { id: string; product_name: string; sku: string; color: string; size: string; quantity: number; unit_price: number; line_total: number }[];
};

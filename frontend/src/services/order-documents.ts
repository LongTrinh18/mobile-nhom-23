import type { OrderPrintDocument } from '../types/order-documents';
import { orderDate } from './admin-orders';

export const orderDocumentLabels = { sale: 'Phiếu bán hàng', receipt: 'Biên nhận thanh toán' };
const statusLabels: Record<string, string> = { pending: 'Chờ xác nhận', confirmed: 'Đã xác nhận', ready_for_pickup: 'Sẵn sàng nhận',
  completed: 'Đã nhận hàng', shipping: 'Đang giao', delivered: 'Đã giao hàng', delivery_failed: 'Giao thất bại', cancelled: 'Đã hủy', expired: 'Hết hạn' };
export const escapeDocumentHtml = (value: unknown): string => String(value ?? '').replace(/[&<>"']/g,
  char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
const money = (value: number) => value.toLocaleString('vi-VN') + ' đ';
export function validateOrderPrintDocument(value: unknown): OrderPrintDocument {
  const d = value as OrderPrintDocument;
  const invalid = () => { throw new Error('ORDER_DOCUMENT_INCONSISTENT: Chi tiết và số tiền đơn chưa khớp hoặc thiếu dữ liệu. Kiểm tra đơn trước khi in.'); };
  const integer = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
  if (!d || !['sale', 'receipt'].includes(d.document_type) || d.currency !== 'VND' ||
    !['pickup', 'delivery'].includes(d.fulfillment_type) || d.payment_method !== 'cod' ||
    !['paid', 'unpaid'].includes(d.payment_status) || !Object.hasOwn(statusLabels, d.status) ||
    !Array.isArray(d.items) || !d.items.length) invalid();
  for (const key of ['document_code', 'order_id', 'order_code', 'branch_code', 'branch_name', 'branch_address', 'customer_name', 'customer_phone'] as const)
    if (typeof d[key] !== 'string' || !d[key].trim()) invalid();
  for (const date of [d.generated_at, d.created_at]) if (!date || Number.isNaN(Date.parse(date))) invalid();
  if (d.fulfillment_type === 'delivery' && (typeof d.delivery_address !== 'string' || !d.delivery_address.trim())) invalid();
  for (const n of [d.subtotal_amount, d.discount_amount, d.shipping_fee, d.total_amount]) if (!integer(n)) invalid();
  let subtotal = 0;
  const seen = new Set<string>();
  for (const item of d.items) {
    if (!item || !integer(item.quantity) || item.quantity < 1 || !integer(item.unit_price) || !integer(item.line_total) ||
      item.line_total !== item.quantity * item.unit_price || !item.id || seen.has(item.id)) invalid();
    seen.add(item.id);
    for (const field of ['product_name', 'sku', 'color', 'size'] as const) if (typeof item[field] !== 'string' || !item[field].trim()) invalid();
    subtotal += item.line_total;
  }
  if (!Number.isSafeInteger(subtotal) || subtotal !== d.subtotal_amount || d.discount_amount > subtotal ||
    subtotal - d.discount_amount + d.shipping_fee !== d.total_amount ||
    (d.fulfillment_type === 'pickup' && d.shipping_fee !== 0)) invalid();
  if (d.document_type === 'receipt' && (d.payment_status !== 'paid' || !['completed', 'delivered'].includes(d.status)))
    throw new Error('RECEIPT_NOT_PAYABLE: Chỉ in biên nhận khi đơn hoàn tất và đã thanh toán');
  return d;
}
export function renderOrderDocumentHtml(value: OrderPrintDocument): string {
  const d = validateOrderPrintDocument(value), e = escapeDocumentHtml;
  const row = (label: string, text: unknown) => '<div class="field"><span>' + e(label) + '</span><strong>' + e(text || '—') + '</strong></div>';
  const received = d.document_type === 'receipt' ? '<p class="received">Đã nhận thanh toán: <strong>' + e(money(d.total_amount)) + '</strong></p>' : '';
  return '<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; style-src &#39;unsafe-inline&#39;; base-uri &#39;none&#39;; form-action &#39;none&#39;">' +
    '<title>' + e(d.document_code) + '</title><style>' + documentStyles + '</style></head><body><main>' +
    '<header><div class="brand">CLOUD</div><div><h1>' + e(orderDocumentLabels[d.document_type]) + '</h1><div class="ref">' + e(d.document_code) + '</div></div></header>' +
    '<div class="meta"><section><h2>Thông tin đơn hàng</h2>' + row('Mã đơn', d.order_code) + row('Đặt lúc (UTC+7)', orderDate(d.created_at)) +
    row('Trạng thái đơn', statusLabels[d.status]) + row('Dữ liệu lúc (UTC+7)', orderDate(d.generated_at)) +
    (d.completed_at ? row('Hoàn tất (UTC+7)', orderDate(d.completed_at)) : '') + '</section>' +
    '<section><h2>Khách hàng</h2>' + row('Người nhận', d.customer_name) + row('Điện thoại', d.customer_phone) +
    row('Cách nhận', d.fulfillment_type === 'pickup' ? 'Nhận tại cửa hàng' : 'Giao hàng tận nơi') +
    (d.fulfillment_type === 'delivery' ? row('Địa chỉ giao', d.delivery_address) : '') + '</section></div>' +
    '<section class="branch"><h2>' + e(d.fulfillment_type === 'pickup' ? 'Cửa hàng nhận hàng' : 'Chi nhánh xử lý') + '</h2>' +
    '<p>' + e(d.branch_code + ' · ' + d.branch_name) + '<br>' + e(d.branch_address) + (d.branch_phone ? '<br>Điện thoại: ' + e(d.branch_phone) : '') +
    (d.fulfillment_type === 'pickup' && d.pickup_deadline ? '<br>Hạn nhận (UTC+7): ' + e(orderDate(d.pickup_deadline)) : '') + '</p></section>' +
    '<table aria-label="Sản phẩm theo giá lúc mua"><colgroup><col style="width:6%"><col style="width:42%"><col style="width:8%"><col style="width:21%"><col style="width:23%"></colgroup>' +
    '<thead><tr><th>STT</th><th>Sản phẩm / SKU</th><th class="num">SL</th><th class="num">Đơn giá lúc mua</th><th class="num">Thành tiền</th></tr></thead><tbody>' +
    d.items.map((item, index) => '<tr><td>' + (index + 1) + '</td><td><strong>' + e(item.product_name) + '</strong><small>' +
      e(item.sku + ' · ' + item.color + ' · Size ' + item.size) + '</small></td><td class="num">' + item.quantity + '</td><td class="num">' +
      e(money(item.unit_price)) + '</td><td class="num">' + e(money(item.line_total)) + '</td></tr>').join('') + '</tbody></table>' +
    '<section class="settlement"><div class="totals">' + row('Tiền hàng', money(d.subtotal_amount)) + row('Giảm giá', money(d.discount_amount)) +
    (d.voucher_code ? row('Mã ưu đãi', d.voucher_code) : '') + row('Phí giao hàng', money(d.shipping_fee)) +
    '<div class="grand">' + row('Tổng tiền đơn (VND)', money(d.total_amount)) + '</div></div>' +
    '<div class="payment">' + row('Phương thức', 'Thanh toán khi nhận hàng (COD)') + row('Thanh toán', d.payment_status === 'paid' ? 'Đã thanh toán' : 'Chưa thanh toán') + received +
    '</div><p class="disclaimer">Chứng từ nội bộ · Không phải hóa đơn điện tử.</p></section></main></body></html>';
}
const documentStyles = '@page{size:A4 portrait;margin:12mm}' +
  '*{box-sizing:border-box}body{margin:0;color:#182942;font:12px/1.5 Arial,Helvetica,sans-serif;background:#fff}' +
  'main{max-width:190mm;margin:auto;padding:8mm}header{display:flex;justify-content:space-between;align-items:center;gap:16px;padding-bottom:18px;border-bottom:3px solid #1d63f0}' +
  '.brand{font-size:26px;font-weight:800;letter-spacing:4px;color:#1d63f0}h1{font-size:23px;margin:0;text-align:right}.ref{color:#4d607c;text-align:right;overflow-wrap:anywhere}' +
  'h2{font-size:12px;text-transform:uppercase;letter-spacing:.7px;margin:0 0 9px;color:#4d607c}.meta{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin:22px 0}' +
  '.field{display:flex;justify-content:space-between;gap:15px;margin:5px 0}.field>span{color:#4d607c}.field>strong{text-align:right;overflow-wrap:anywhere;max-width:68%}' +
  '.branch{padding:12px 14px;background:#f2f5fb;border:1px solid #e0e6f0;margin-bottom:20px}.branch p{margin:0;overflow-wrap:anywhere}' +
  'table{width:100%;border-collapse:collapse;table-layout:fixed}th{font-size:11px;text-align:left;background:#edf2fa;color:#29446b}' +
  'th,td{padding:10px 7px;border-bottom:1px solid #dce3ee;vertical-align:top;overflow-wrap:anywhere}td small{display:block;color:#4d607c;margin-top:4px}' +
  '.num{text-align:right}td.num{white-space:nowrap;font-variant-numeric:tabular-nums}.settlement{break-inside:avoid;page-break-inside:avoid;margin-top:18px}' +
  '.totals{margin-left:auto;max-width:340px}.totals .field{padding:3px 0}.grand{border-top:2px solid #1d63f0;padding-top:6px;font-size:16px}.payment{border-top:1px solid #dce3ee;margin-top:18px;padding-top:12px}' +
  '.received{font-size:15px;color:#176644}.disclaimer{margin:18px 0 0;text-align:center;color:#60718a;font-size:11px}' +
  '@media screen and (max-width:600px){main{padding:14px}.meta{grid-template-columns:1fr;gap:16px}header{align-items:flex-start;flex-direction:column}h1,.ref{text-align:left}h1{font-size:20px}' +
  'th,td{padding:7px 3px;font-size:10px}th{font-size:9px}td.num{white-space:normal}.brand{font-size:22px}.grand{font-size:14px}}' +
  '@media print{body{font-size:11px}main{max-width:none;padding:0}thead{display:table-header-group}tr{break-inside:avoid;page-break-inside:avoid}h2{break-after:avoid}p{orphans:3;widows:3}}';

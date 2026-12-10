import { db } from './client';
import { unwrap } from './errors';
import { validateAdminContext } from '../services/admin-access';
import type { AdminContext, AdminDashboard, AdminInventoryPage, InventorySaleFilter, InventoryStockFilter, AdminOrderDetail, AdminOrderRow, AdminPage, AdminOrderIntent, AdminOrderTransition } from '../types/admin';

export async function getAdminContext(): Promise<AdminContext> {
  return validateAdminContext(unwrap(await db().rpc('get_admin_context')) as AdminContext);
}

export async function signInAdmin(email: string, password: string): Promise<AdminContext> {
  const client = db();
  const { error } = await client.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw error;
  try { return await getAdminContext(); }
  catch (failure) {
    await client.auth.signOut({ scope: 'local' }).catch(() => {});
    throw failure;
  }
}

export async function getAdminDashboard(branchId: string | null): Promise<AdminDashboard> {
  return unwrap(await db().rpc('get_admin_dashboard', { p_branch_id: branchId })) as AdminDashboard;
}
export async function getAdminOrders(input: { branchId: string | null; search?: string; status?: string; offset?: number; fulfillment?: 'all' | 'pickup' | 'delivery' }): Promise<AdminPage<AdminOrderRow>> {
  return unwrap(await db().rpc('get_admin_orders', {
    p_branch_id: input.branchId, p_search: input.search ?? null, p_status: !input.status || input.status === 'all' ? null : input.status,
    p_fulfillment_type: !input.fulfillment || input.fulfillment === 'all' ? null : input.fulfillment,
    p_offset: input.offset ?? 0, p_limit: 25,
  })) as AdminPage<AdminOrderRow>;
}
export async function getAdminOrder(id: string): Promise<AdminOrderDetail> {
  return requireOrderWorkflow(unwrap(await db().rpc('get_admin_order', { p_order_id: id })) as AdminOrderDetail);
}
function requireOrderWorkflow(order: AdminOrderDetail): AdminOrderDetail {
  if (!order || !Array.isArray(order.history) || !Array.isArray(order.allowed_transitions)) throw new Error('ORDER_WORKFLOW_NOT_CONFIGURED');
  return order;
}
export async function transitionAdminOrder(intent: AdminOrderIntent): Promise<AdminOrderTransition> {
  const result = unwrap(await db().rpc('transition_order', {
    p_order_id: intent.orderId, p_expected_status: intent.expectedStatus, p_new_status: intent.targetStatus,
    p_request_id: intent.requestId, p_reason: intent.reason,
  })) as AdminOrderTransition;
  return { ...result, order: requireOrderWorkflow(result.order) };
}
export async function getAdminInventory(input: { branchId: string | null; search?: string; offset?: number;
  stockFilter?: InventoryStockFilter; saleFilter?: InventorySaleFilter }): Promise<AdminInventoryPage> {
  return unwrap(await db().rpc('get_admin_inventory', {
    p_branch_id: input.branchId, p_search: input.search ?? null, p_offset: input.offset ?? 0, p_limit: 25,
    p_stock_filter: input.stockFilter ?? 'all', p_sale_filter: input.saleFilter ?? 'all',
  })) as AdminInventoryPage;
}

export function adminErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const code = (error as { code?: string; cause?: { code?: string } } | null)?.cause?.code
    ?? (error as { code?: string } | null)?.code;
  if (code === 'PGRST202' || /could not find.*function/i.test(message)) return 'Hệ thống quản trị chưa được cấu hình. Vui lòng liên hệ quản trị viên.';
  if (/FORBIDDEN|permission denied/i.test(message)) return 'Tài khoản không có quyền quản trị hoặc chưa được phân công chi nhánh hợp lệ.';
  if (/NOT_AUTHENTICATED|JWT|session.*expired/i.test(message)) return 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.';
  if (/CONVERSATION_NOT_FOUND/.test(message)) return 'Không tìm thấy hội thoại trong phạm vi của bạn.';
  if (/CONVERSATION_CLOSED/.test(message)) return 'Hội thoại đã kết thúc. Tải lại để xem trạng thái hiện tại.';
  if (/SUPPORT_REQUEST_CONFLICT/.test(message)) return 'Mã gửi tin đã được dùng cho nội dung khác. Tải lại hội thoại để kiểm tra.';
  if (/RECEIPT_NOT_PAYABLE/.test(message)) return 'Chỉ in biên nhận khi đơn hoàn tất và đã thanh toán. Phiếu bán hàng vẫn thể hiện trạng thái hiện tại.';
  if (/ORDER_DOCUMENT_INCONSISTENT|INVALID_ORDER_DOCUMENT/.test(message)) return 'Dữ liệu đơn chưa đủ hoặc số tiền chưa khớp. Kiểm tra đơn hàng trước khi in.';
  if (/STOCK_DOCUMENT_NOT_FOUND/.test(message)) return 'Không tìm thấy phiếu kho trong phạm vi của bạn.';
  if (/STOCK_DOCUMENT_REQUEST_CONFLICT/.test(message)) return 'Mã thao tác đã được dùng cho phiếu khác. Mở danh sách để kiểm tra.';
  if (/INVALID_STOCK_DOCUMENT|INSUFFICIENT_FREE_STOCK/.test(message)) return message.replace(/^.*?(?:INVALID_STOCK_DOCUMENT|INSUFFICIENT_FREE_STOCK):\s*/, '');
  if (/RECEIPT_NOT_FOUND/.test(message)) return 'Không tìm thấy phiếu nhập trong phạm vi của bạn.';
  if (/RECEIPT_REQUEST_CONFLICT/.test(message)) return 'Mã lập phiếu đã được dùng cho nội dung khác. Mở danh sách để kiểm tra phiếu đã lập.';
  if (/INVALID_RECEIPT|INVALID_QUANTITY|RECEIPT_REQUIRED/.test(message)) return message.replace(/^.*?(?:INVALID_RECEIPT|INVALID_QUANTITY|RECEIPT_REQUIRED):\s*/, '');
  if (/22003|integer out of range|numeric.*overflow/i.test(message)) return 'Số lượng vượt giới hạn lưu trữ. Tồn kho chưa thay đổi.';
  if (/ORDER_WORKFLOW_NOT_CONFIGURED/.test(message)) return 'Chức năng xử lý đơn chưa được cấu hình. Vui lòng liên hệ quản trị viên.';
  if (/ORDER_CONFLICT|INVALID_TRANSITION/.test(message)) return 'Đơn đã đổi trạng thái hoặc thao tác không còn hợp lệ. Tải trạng thái mới trước khi xử lý tiếp.';
  if (/REQUEST_CONFLICT/.test(message)) return 'Thao tác này đã được dùng cho nội dung khác. Tải trạng thái mới để kiểm tra.';
  if (/VERSION_CONFLICT/i.test(message)) return 'Sản phẩm đã được người khác cập nhật. Bản nhập của bạn được giữ lại; tải bản mới trước khi sửa tiếp.';
  if (/DUPLICATE_CATALOG/i.test(message)) return 'Mã sản phẩm, SKU hoặc cặp màu/size đã tồn tại. Kiểm tra cả dữ liệu ngừng kinh doanh.';
  if (/PRODUCT_NOT_FOUND/i.test(message)) return 'Không tìm thấy sản phẩm.';
  if (/INVALID_PRICE|INVALID_VARIANT|INVALID_MEDIA|INVALID_REQUEST/i.test(message)) {
    const detail = message.replace(/^.*?(?:INVALID_PRICE|INVALID_VARIANT|INVALID_MEDIA|INVALID_REQUEST):\s*/i, '');
    return detail || 'Kiểm tra lại dữ liệu đã nhập.';
  }
  if (/ORDER_NOT_FOUND/i.test(message)) return 'Không tìm thấy đơn hàng trong phạm vi của bạn.';
  if (/Invalid login credentials/i.test(message)) return 'Email hoặc mật khẩu chưa đúng.';
  if (/network|fetch|timeout/i.test(message)) return 'Không kết nối được máy chủ. Vui lòng thử lại.';
  return 'Không thể hoàn tất yêu cầu. Vui lòng thử lại hoặc liên hệ quản trị viên.';
}

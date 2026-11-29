/** Lỗi: tách mã lỗi từ database ("OUT_OF_STOCK: ...") và câu thông báo tiếng Việt. */
import type { PostgrestError } from '@supabase/supabase-js';

export type ApiErrorCode =
  | 'NOT_CONFIGURED' | 'NOT_AUTHENTICATED' | 'INVALID_CUSTOMER' | 'INVALID_BRANCH' | 'EMPTY_ORDER'
  | 'INVALID_QUANTITY' | 'VARIANT_NOT_FOUND' | 'VARIANT_NOT_AVAILABLE'
  | 'OUT_OF_STOCK' | 'ORDER_NOT_FOUND' | 'INVALID_TRANSITION' | 'FORBIDDEN'
  | 'USER_NOT_FOUND'
  | 'TOO_MANY_ITEMS' | 'NO_BRANCH_AVAILABLE' | 'INVALID_FULFILLMENT' | 'MISSING_ADDRESS'
  | 'OUT_OF_DELIVERY_AREA' | 'INVALID_VOUCHER' | 'INVALID_REQUEST'
  | 'CONVERSATION_NOT_FOUND' | 'CONVERSATION_CLOSED' | 'NOT_PURCHASED'
  | 'UNKNOWN';

export class ApiError extends Error {
  /** Mã lỗi để rẽ nhánh trong code */
  code: ApiErrorCode;
  /** Phần sau dấu ":" — với OUT_OF_STOCK là danh sách SKU, ví dụ "AT001-BLACK-M (cần 2, còn 1)" */
  detail: string;
  constructor(code: ApiErrorCode, detail: string, raw?: unknown) {
    super(`${code}: ${detail}`);
    this.code = code;
    this.detail = detail;
    this.cause = raw;
  }
}

const KNOWN_CODES: ApiErrorCode[] = [
  'NOT_CONFIGURED',
  'NOT_AUTHENTICATED', 'INVALID_CUSTOMER', 'INVALID_BRANCH', 'EMPTY_ORDER',
  'INVALID_QUANTITY', 'VARIANT_NOT_FOUND', 'VARIANT_NOT_AVAILABLE', 'OUT_OF_STOCK',
  'ORDER_NOT_FOUND', 'INVALID_TRANSITION', 'FORBIDDEN', 'USER_NOT_FOUND',
  'TOO_MANY_ITEMS', 'NO_BRANCH_AVAILABLE', 'INVALID_FULFILLMENT', 'MISSING_ADDRESS',
  'OUT_OF_DELIVERY_AREA', 'INVALID_VOUCHER', 'INVALID_REQUEST',
  'CONVERSATION_NOT_FOUND', 'CONVERSATION_CLOSED', 'NOT_PURCHASED',
];

/** Hàm SQL báo lỗi dạng "MÃ_LỖI: chi tiết" → tách thành ApiError */
function toApiError(err: PostgrestError | Error): ApiError {
  const msg = err.message ?? '';
  const m = msg.match(/^([A-Z_]+):\s*(.*)$/s);
  if (m && (KNOWN_CODES as string[]).includes(m[1])) {
    return new ApiError(m[1] as ApiErrorCode, m[2], err);
  }
  return new ApiError('UNKNOWN', msg, err);
}

export function unwrap<T>(res: { data: T | null; error: PostgrestError | null }): T {
  if (res.error) throw toApiError(res.error);
  return res.data as T;
}

function errorCode(raw: unknown): string | undefined {
  const code = (raw as { code?: unknown } | null | undefined)?.code;
  return typeof code === 'string' && /^[A-Z0-9_]{3,12}$/.test(code) ? code : undefined;
}

/** Câu thông báo hiển thị cho người dùng */
export function friendlyMessage(e: unknown): string {
  if (!(e instanceof ApiError)) return 'Có lỗi xảy ra, vui lòng thử lại.';
  switch (e.code) {
    case 'NOT_CONFIGURED':        return 'Ứng dụng chưa kết nối máy chủ.';
    case 'NOT_AUTHENTICATED':     return 'Bạn cần đăng nhập để tiếp tục.';
    case 'OUT_OF_STOCK':          return `Hết hàng tại chi nhánh đã chọn: ${e.detail}. Hãy giảm số lượng hoặc chọn chi nhánh khác.`;
    case 'VARIANT_NOT_AVAILABLE':
    case 'VARIANT_NOT_FOUND':     return 'Sản phẩm này hiện không còn bán.';
    case 'INVALID_BRANCH':        return 'Chi nhánh không còn hoạt động, vui lòng chọn chi nhánh khác.';
    case 'INVALID_CUSTOMER':      return 'Vui lòng nhập tên và số điện thoại hợp lệ (ví dụ: 0912345678).';
    case 'EMPTY_ORDER':           return 'Giỏ hàng đang trống.';
    case 'INVALID_QUANTITY':      return 'Số lượng mỗi sản phẩm phải từ 1 đến 10.';
    case 'TOO_MANY_ITEMS':        return 'Mỗi đơn tối đa 20 sản phẩm khác nhau.';
    case 'NO_BRANCH_AVAILABLE':   return `Không có chi nhánh nào đủ hàng cho cả đơn. ${e.detail}. Hãy bỏ bớt hoặc giảm số lượng.`;
    case 'INVALID_FULFILLMENT':   return 'Vui lòng chọn cách nhận hàng.';
    case 'MISSING_ADDRESS':       return 'Vui lòng nhập địa chỉ giao hàng.';
    case 'OUT_OF_DELIVERY_AREA':  return 'Địa chỉ nằm ngoài khu vực giao hàng (chỉ giao trong TP.HCM).';
    case 'INVALID_VOUCHER':       return 'Mã giảm giá không hợp lệ hoặc không áp dụng cho đơn này.';
    case 'INVALID_TRANSITION':    return 'Không thể thực hiện thao tác này với đơn ở trạng thái hiện tại.';
    case 'ORDER_NOT_FOUND':       return 'Không tìm thấy đơn hàng.';
    case 'FORBIDDEN':             return 'Bạn không có quyền thực hiện thao tác này.';
    case 'USER_NOT_FOUND':        return 'Không tìm thấy tài khoản.';
    case 'INVALID_REQUEST':       return 'Thông tin gửi lên chưa hợp lệ. Vui lòng tải lại và thử lại.';
    case 'CONVERSATION_NOT_FOUND': return 'Không tìm thấy cuộc trò chuyện.';
    case 'NOT_PURCHASED':         return 'Bạn chỉ đánh giá được sản phẩm đã nhận hàng.';
    case 'CONVERSATION_CLOSED':   return 'Cuộc trò chuyện đã kết thúc. Gửi tin mới để bắt đầu cuộc trò chuyện khác.';
    default:
      if (/network|fetch|timeout/i.test(e.detail)) return 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.';
      // Unknown errors keep their Postgres/PostgREST code (e.g. 22P02, PGRST202) so a screenshot is enough to diagnose.
      return 'Có lỗi xảy ra, vui lòng thử lại.' + (errorCode(e.cause) ? ` (mã lỗi: ${errorCode(e.cause)})` : '');
  }
}

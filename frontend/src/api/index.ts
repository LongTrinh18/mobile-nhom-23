/**
 * api/ — lớp gọi Supabase cho app.
 * Màn hình chỉ cần:  import { getCatalog, placeOrder, friendlyMessage } from '../api';
 *
 *  client.ts      db(): dùng lại client ở src/lib/supabase.ts
 *  types.ts       kiểu dữ liệu
 *  errors.ts      ApiError, friendlyMessage
 *  media.ts       ghép link ảnh/video
 *  authApi.ts     đăng ký, đăng nhập, hồ sơ
 *  catalogApi.ts  danh mục, chi nhánh, sản phẩm, tồn kho, bảng size, gợi ý
 *  cartApi.ts     giỏ hàng
 *  orderApi.ts    đặt đơn, xem đơn, đổi trạng thái
 *  notificationApi.ts  thông báo trạng thái đơn, đánh dấu đã đọc, Realtime
 *  supportApi.ts  chat khách ↔ nhân viên cửa hàng
 *  reviewApi.ts   đánh giá sản phẩm
 *  adminApi.ts    nhập hàng, đổi vai trò
 *  format.ts      nhãn trạng thái, định dạng tiền
 */
export * from './client';
export * from './types';
export * from './errors';
export * from './media';
export * from './authApi';
export * from './catalogApi';
export * from './cartApi';
export * from './orderApi';
export * from './notificationApi';
export * from './supportApi';
export * from './reviewApi';
export * from './adminApi';
export * from './format';

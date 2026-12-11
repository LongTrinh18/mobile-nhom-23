# Tồn kho theo chi nhánh

Màn hình `/admin/inventory`, cập nhật ngày 06/12/2026. Dùng schema tồn kho của B và quyền từ migration 18; [migration 20](../database/migrations/20_branch_inventory.sql) bổ sung bộ lọc và tổng hợp cho màn hình này.

## Số lượng và trạng thái

Mỗi dòng tương ứng **một chi nhánh + một SKU**.

| Chỉ số hiển thị | Trường API | Ý nghĩa |
|---|---|---|
| Tồn thực tế | quantity | Tổng số hàng còn tại chi nhánh |
| Đang giữ | reserved_quantity | Số đã giữ cho đơn đang xử lý |
| Có thể bán | sellable_quantity | quantity − reserved_quantity khi chi nhánh, sản phẩm và SKU đều đang kinh doanh; ngược lại bằng 0 |

`available_quantity` vẫn là số dư vật lý `quantity − reserved_quantity` để giữ hợp đồng API trước đây. Không dùng trường này thay cho số có thể bán của SKU đã ngừng kinh doanh.

SKU đang kinh doanh chưa có dòng kho được hiển thị số 0 và trạng thái **Chưa nhập kho**. Không tạo bản ghi hoặc tự nhập số lượng khi tra cứu. SKU/sản phẩm đã ngừng hoặc chi nhánh đã đóng vẫn giữ các dòng kho có thật; không đổi tồn thực tế hoặc số đang giữ.

Trạng thái gồm Còn hàng, Đã giữ hết, Hết hàng, Chưa nhập kho, Ngừng kinh doanh và Chi nhánh đóng. Không tự gán ngưỡng “sắp hết hàng” khi chưa có quy định của B.

Ba ô tổng số lượng tính trên **toàn bộ kết quả đang lọc**, bao gồm các trang chưa hiển thị. Không cộng lại chỉ 25 dòng trên trang hiện tại.

## Quyền và bộ lọc

- Admin xem toàn hệ thống hoặc chọn chi nhánh ở thanh phạm vi. Có thể tra cứu kho của chi nhánh đã đóng.
- Nhân viên `manager` chỉ đọc chi nhánh được phân công, không có lựa chọn toàn hệ thống. Manager của chi nhánh không hoạt động, khách, người thiếu profile và người chưa đăng nhập bị RPC từ chối.
- Backend lấy role/branch từ `auth.uid()` và `profiles` ở mỗi yêu cầu. `p_branch_id=null` của manager luôn là chi nhánh được phân công; gửi chi nhánh khác bị từ chối, không nhận được cả số dòng lẫn tổng số lượng.
- RLS trên bảng inventory từ migration 18 vẫn chặn đọc tồn thực tế/đang giữ của chi nhánh khác. Catalog mua sắm công khai tiếp tục đọc số khả dụng qua view/RPC công khai, không đọc bảng kho riêng.

Tìm theo SKU, mã/tên sản phẩm, màu hoặc size, không phân biệt hoa/thường. Dấu `%` và `_` được tìm như ký tự thường, không mở rộng thành wildcard.

| Bộ lọc | Giá trị |
|---|---|
| Mức tồn kho | Tất cả; Có thể bán > 0; Có thể bán = 0; Đang giữ > 0; Chưa nhập kho |
| Tình trạng kinh doanh | Tất cả; Đang kinh doanh; Ngừng kinh doanh / chi nhánh đóng |
| Chi nhánh | Admin toàn hệ thống/từng chi nhánh; manager cố định theo phân công |

Bộ lọc và phân trang đều thực hiện trên server, sau khi xác định quyền. Đổi chi nhánh hoặc bộ lọc đưa phân trang về đầu. Khi một phản hồi của chi nhánh cũ đến trễ, giao diện bỏ phản hồi đó và không thay dữ liệu của chi nhánh mới.

Có nút **Làm mới**, thời điểm truy vấn theo UTC+7, trạng thái tải/rỗng/lỗi và thử lại. Màn hình rộng dùng bảng, màn hình hẹp dùng thẻ SKU với ba số lượng. Không có nhập/sửa trực tiếp số lượng trên màn hình tra cứu này; nghiệp vụ đơn hàng và xác nhận [phiếu nhập kho](PHIEU_NHAP_KHO.md) cập nhật kho. Từ migration 22, lập phiếu chưa cộng tồn; restock trực tiếp bị chặn. [Phiếu xuất/điều chỉnh](XUAT_KHO_VA_DIEU_CHINH_TON.md) từ migration 23 chỉ đổi tồn khi xác nhận, không giảm vào lượng đang giữ; mỗi phiếu có lịch sử trước-sau.

## API

```typescript
const { data, error } = await supabase.rpc('get_admin_inventory', {
  p_branch_id: null,     // Admin: toàn hệ thống; manager: chi nhánh được phân công
  p_limit: 25,
  p_offset: 0,
  p_search: null,
  p_stock_filter: 'all',
  p_sale_filter: 'all',
})
```

- stock_filter: `all | available | unavailable | reserved | not_stocked`.
- sale_filter: `all | selling | stopped`.
- Kết quả: `total`, `items`, `totals: {quantity, reserved_quantity, sellable_quantity}`, `generated_at`.
- items thêm mã chi nhánh/sản phẩm, cờ kinh doanh, sellable_quantity, has_inventory và inventory_updated_at.
- Giới hạn tối đa 100 dòng; mặc định 25. Chuỗi tìm tối đa 200 ký tự. Giá trị bộ lọc lạ trả INVALID_REQUEST.
- Function SECURITY DEFINER với search_path cố định; EXECUTE chỉ cho authenticated, và kiểm tra role/chi nhánh bên trong.

Migration 20 thay chữ ký bốn tham số bằng chữ ký sáu tham số có mặc định, tránh trùng overload trong PostgREST. Lời gọi cũ dùng bốn tham số vẫn được nhận; các trường total/items/available_quantity được giữ. Migration không ghi hoặc thay đổi bản ghi inventory.

## Triển khai và kiểm tra

1. Chạy các migration đến 19, sau đó chạy toàn bộ `20_branch_inventory.sql` bằng tài khoản quản trị trong Supabase SQL Editor.
2. Cập nhật frontend tương ứng. UI mới gửi hai bộ lọc; chưa áp dụng migration 20 sẽ báo hệ thống chưa được cấu hình.
3. Nếu chạy lại migration cũ thay get_admin_inventory, áp dụng lại 20 → 21 → 22 → 23 → 24 → 25 theo thứ tự để giữ API đơn hàng, phiếu kho và chứng từ in mới nhất. File 20 chạy lại được.
4. `cd frontend`, `npm run web -- --port 8086`, mở `http://localhost:8086/admin/inventory`.

```powershell
npm run test:admin:inventory
npm test
npm run lint -- --no-cache
npm run typecheck
.\node_modules\.bin\expo.cmd export --platform web --output-dir .expo/admin-export
```

11 kiểm thử tồn kho mới chạy PostgreSQL nhúng PGlite với toàn bộ migration 01–20: số thực/giữ/có thể bán, số 0 cho SKU mới, ngừng bán/chi nhánh đóng, lọc trước tổng hợp/phân trang, tổng trên các trang khác, tìm kiếm, quyền Admin/manager, chi nhánh giả, đổi phân công/thu hồi quyền, RLS, catalog công khai, tham số không hợp lệ và nâng cấp chạy lại không thay đổi dữ liệu.

Tổng suite **250/250 đạt** (cục bộ; [Supabase thật còn lỗi quyền tồn kho](KIEM_TRA_TICH_HOP_VA_PHAN_QUYEN_2026-12-07.md)); lint, TypeScript và build web đạt. Edge kiểm tra bản production cục bộ bằng fixture Supabase: 59 dòng trên nhiều trang; Admin toàn hệ thống/từng chi nhánh; lọc/tìm/xóa bộ lọc; rỗng/lỗi/thử lại; phản hồi cũ đến trễ; manager sửa URL, đổi chi nhánh phân công và bị thu hồi quyền; giao diện 390 px. Không có JavaScript page errors. Bằng chứng ở `frontend/.expo/admin-inventory-qa/`, không commit.

Migration 20 chưa được áp dụng lên Supabase thật trong phiên phát triển này. Kiểm thử SQL cục bộ và trình duyệt fixture không thay thế việc triển khai và kiểm tra bằng tài khoản thật.

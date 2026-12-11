# Web quản trị Cloud

Cập nhật ngày 07/12/2026. Dùng chung frontend Expo Router/React Native Web và Supabase Auth với ứng dụng Cloud. Đối chiếu [thiết kế phân rã chức năng](PHAN_RA_CHUC_NANG_VA_THIET_KE_WEB_QUAN_TRI.md) và schema/RLS/RPC của B trong `database/migrations`.

**Kết quả tích hợp 07/12/2026:** cục bộ đạt 250/250 và 8/8 bộ Edge; **backend thật chưa đạt**: anonymous vẫn đọc được tồn thực tế/đang giữ. Xem [báo cáo, phạm vi kiểm tra và gói nâng cấp](KIEM_TRA_TICH_HOP_VA_PHAN_QUYEN_2026-12-07.md). Chưa áp dụng migration lên Supabase thật.

## Trang và quyền

| Trang | Chức năng | Quyền |
|---|---|---|
| `/admin/login` | Email/mật khẩu; xác minh quyền từ backend | Tài khoản được cấp |
| `/admin` | Tổng đơn, đơn chờ, giá trị đơn hoàn tất, tồn khả dụng; toàn bộ thời gian | Admin/nhân viên theo chi nhánh |
| `/admin/orders` | Tìm mã/tên/điện thoại, lọc trạng thái/cách nhận, phân trang | Admin/nhân viên theo chi nhánh |
| `/admin/orders/:id` | Chi tiết, xử lý trạng thái đúng cách nhận, lịch sử người xử lý/lý do | Admin/nhân viên theo chi nhánh |
| `/admin/orders/:id/print` | Phiếu bán/biên nhận theo giá lúc mua; xem trước, in/lưu PDF A4 | Admin/nhân viên theo chi nhánh |
| `/admin/inventory` | Tồn thực tế, đang giữ, có thể bán; tổng theo bộ lọc; tìm/lọc/phân trang | Admin/nhân viên theo chi nhánh |
| `/admin/receipts` | Danh sách phiếu, tìm mã/SKU/người lập, lọc/phân trang | Admin/nhân viên theo chi nhánh |
| `/admin/receipts/new` | Lập phiếu nhiều SKU, chưa cộng tồn | Admin/nhân viên theo chi nhánh |
| `/admin/receipts/:id` | Chi tiết, người/thời điểm; xác nhận cộng tồn một lần | Admin/nhân viên theo chi nhánh |
| `/admin/stock-operations` | Danh sách, tìm/lọc phiếu xuất và điều chỉnh | Admin/nhân viên theo chi nhánh |
| `/admin/stock-operations/new` | Lập phiếu có lý do, nhiều SKU, chưa đổi tồn | Admin/nhân viên theo chi nhánh |
| `/admin/stock-operations/:id` | Xác nhận một lần; tồn trước/sau, người/thời điểm | Admin/nhân viên theo chi nhánh |
| `/admin/inbox` | Tìm/lọc/phân trang hội thoại, tin chưa đọc, AI/nhân viên | Admin toàn bộ; manager đúng chi nhánh và Hỏi chung |
| `/admin/inbox/:id` | Chat hiện có, tin cũ, trả lời/trả AI/kết thúc, đơn liên quan | Cùng quyền hội thoại; backend kiểm tra từng thao tác |
| `/admin/products` | Danh sách, tìm tên/mã/SKU, lọc trạng thái | Chỉ Admin |
| `/admin/products/new` | Tạo sản phẩm, SKU, ảnh | Chỉ Admin |
| `/admin/products/:id/edit` | Sửa giá, màu, size, ảnh; ngừng kinh doanh | Chỉ Admin |

Giữ tên role của B: `manager` là nhân viên được phân công một chi nhánh. Admin xem toàn hệ thống và lọc chi nhánh; nhân viên chỉ xem chi nhánh được phân công. Khách, người thiếu profile, manager chưa được phân công hoặc chi nhánh ngừng hoạt động không vào được workspace. Danh mục sản phẩm dùng chung toàn hệ thống, chỉ Admin quản lý.

Đơn hàng có giao diện xử lý trạng thái, lịch sử và [phiếu bán/biên nhận in/lưu PDF](PHIEU_BAN_HANG_VA_BIEN_NHAN.md); tồn kho hiện là tra cứu. Nhập kho dùng phiếu chờ xác nhận và chỉ cộng tồn khi xác nhận. Xuất/điều chỉnh dùng phiếu có lý do và lịch sử trước-sau, chỉ giảm vào phần chưa giữ; xem [XUAT_KHO_VA_DIEU_CHINH_TON.md](XUAT_KHO_VA_DIEU_CHINH_TON.md). Chưa có giao diện quản lý tài khoản hoặc báo cáo theo ngày. Xem [PHIEU_NHAP_KHO.md](PHIEU_NHAP_KHO.md). Chi tiết xử lý đơn tại [QUAN_LY_VA_XU_LY_DON_HANG.md](QUAN_LY_VA_XU_LY_DON_HANG.md). Chi tiết quản lý sản phẩm tại [QUAN_LY_SAN_PHAM.md](QUAN_LY_SAN_PHAM.md); tồn kho tại [TON_KHO_CHI_NHANH.md](TON_KHO_CHI_NHANH.md).

## Backend kiểm soát quyền

Backend lấy `auth.uid()` và `profiles.role/branch_id` mỗi yêu cầu. Không tin role từ metadata, URL hay tham số trình duyệt. Với nhân viên, `p_branch_id=null` luôn bị ép về chi nhánh được phân công; chi nhánh giả bị từ chối SQLSTATE `42501`; đơn ngoài phạm vi trả `ORDER_NOT_FOUND`.

Migration 18 siết RLS trên `orders`, `order_items`, `inventory` để truy vấn REST trực tiếp cũng không vượt phạm vi. Nhân viên sở hữu một đơn mua sắm tại chi nhánh khác không dùng quyền chủ đơn để đọc/cancel đơn đó.

Danh mục mua sắm tiếp tục công khai số khả dụng qua `v_inventory_available` và `get_catalog_availability()`; số thực có/đang giữ là dữ liệu vận hành riêng. [Hộp thư nhân viên](HOP_THU_NHAN_VIEN_WEB.md) đã tích hợp cùng chat hiện hữu. Hội thoại gắn đơn theo chi nhánh hiện tại của đơn; Hỏi chung dùng chung cho manager có phân công đang hoạt động theo quy tắc B. Bộ lọc chi nhánh mặc định kèm nhóm chung, có lựa chọn xem riêng.

Migration 19 bổ sung RPC danh mục chỉ dành cho Admin, lưu nguyên tử có kiểm tra version; thu hồi ghi/xóa trực tiếp và chặn xóa cứng sản phẩm/SKU/media. Snapshot đơn hàng giữ tên, SKU, màu, size và ảnh khi danh mục thay đổi. Ảnh được gỡ bằng trạng thái, không xóa file lịch sử.

Migration 21 bổ sung lịch sử bất biến và API chuyển trạng thái: kiểm tra cách nhận, khóa dòng, so trạng thái dự kiến, UUID chống xử lý lặp; hủy/giao thất bại có lý do. RLS lịch sử theo chi nhánh hiện tại của đơn. Hủy từ khách/job cũng có lịch sử; đơn cũ có một mốc trạng thái lúc nâng cấp.

Migration 22 thêm phiếu nhập draft/confirmed và snapshot SKU/người/thời điểm. Xác nhận khóa dòng phiếu, cộng các SKU và lưu xác nhận trong một transaction; gửi lại trả phiếu đã xác nhận, không cộng lần nữa. RPC restock cũ bị chặn để không cộng tồn ngoài quy trình phiếu.

Migration 23 thêm phiếu xuất/điều chỉnh và lịch sử hiệu ứng tồn. Backend khóa phiếu/inventory, kiểm tra tồn thực trừ đang giữ khi xác nhận; lỗi một SKU hoàn tác cả phiếu. Không cho sửa/xóa phiếu hoặc lịch sử đã xác nhận; gửi lại ID không trừ kho lặp.

Migration 24 thêm RPC chỉ đọc chứng từ từ dữ liệu đơn/snapshot, đối chiếu dòng và tổng tiền. Biên nhận chỉ cho đơn completed/delivered đã thanh toán; frontend kiểm tra lại quyền/dữ liệu trước khi in. PDF qua hộp thoại in của trình duyệt, chưa có hóa đơn điện tử.

Migration 25 siết RLS và các RPC chat cũ, không cho nhân viên dùng quyền chủ khách hàng/assigned_staff_id để vượt chi nhánh. List/thread phân trang theo quyền, dùng cùng lịch sử và thông báo; gửi lại cùng UUID không tạo tin/thông báo trùng. Khách hỏi đơn khác chi nhánh sẽ mở cuộc mới, không chuyển lịch sử riêng.

Giao diện xác minh lại quyền khi quay lại cửa sổ/app. Trong lúc xác minh, nội dung bị che nhưng form được giữ nguyên để không mất bản nhập khi chọn ảnh. Đổi tài khoản, chi nhánh hoặc bị thu hồi quyền sẽ loại dữ liệu/phản hồi cũ. Backend áp dụng quyền mới ngay từ yêu cầu tiếp theo dù JWT cũ còn hiệu lực.

## Cài đặt

1. Chạy các migration còn thiếu đúng thứ tự trong [database/README.md](../database/README.md), đến `18_admin_workspace.sql`, `19_admin_products.sql`, `20_branch_inventory.sql`, `21_order_processing.sql`, `22_stock_receipts.sql`, `23_stock_operations.sql`, `24_order_print_documents.sql` rồi `25_admin_support_inbox.sql`. Chạy toàn bộ từng file bằng tài khoản quản trị database.
2. Cập nhật frontend cùng migration 19 vì frontend mới dùng `product_media.is_active`. App/AI cũ đọc bảng `inventory` trực tiếp cần cập nhật sang view khả dụng trước khi dùng quyền kho từ migration 18. Deploy Edge Function hiện có theo `backend/README.md`.
3. Tạo tài khoản trong Supabase Authentication; cấp quyền bằng SQL Editor hoặc RPC `set_user_role` với phiên Admin. Không cấp quyền từ metadata đăng ký.
4. Xác nhận bucket public `product-images` đã có. Frontend chỉ dùng publishable key; không đặt service_role key/mật khẩu database vào frontend.

Ví dụ cấp quyền cho tài khoản đã tồn tại:

```sql
update public.profiles set role='admin',branch_id=null
where id=(select id from auth.users where email='admin@test.com');

update public.profiles
set role='manager',branch_id=(select id from public.branches where code='CN01' and is_active)
where id=(select id from auth.users where email='quanly@test.com');
```

Migration không tự tạo tài khoản thật, cấp role, tạo dữ liệu demo hoặc triển khai lên Supabase. Nếu chạy lại migration cũ thay view/policy/hàm, áp dụng lại 18 → 19 → 20 → 21 → 22 → 23 → 24 → 25 theo thứ tự.

## API workspace

| RPC | Tham số | Kết quả |
|---|---|---|
| `get_admin_context` | Không | user_id, full_name, role, branch_id, branches được phép |
| `get_admin_dashboard` | p_branch_id | order_count, pending_count, completed_count, completed_value, branch_count, available_units |
| `get_admin_orders` | p_branch_id, p_limit, p_offset, p_status, p_search, p_fulfillment_type | total/items; tìm mã/tên/điện thoại; tối đa 100 dòng |
| `get_admin_order` | p_order_id | Đơn/items theo phạm vi, snapshot, history, allowed_transitions |
| `transition_order` | p_order_id, p_expected_status, p_new_status, p_request_id, p_reason | order/repeated; kiểm tra quyền và trạng thái; lưu lịch sử nguyên tử |
| `get_stock_receipts` / `get_stock_receipt` | Chi nhánh/bộ lọc hoặc ID phiếu | Danh sách/chi tiết phiếu đúng quyền |
| `search_receiving_skus` | p_branch_id, p_search | Tối đa 30 SKU đang kinh doanh để lập phiếu |
| `create_stock_receipt` | p_branch_id, p_items, p_request_id, p_note | Phiếu draft/repeated; chưa cộng tồn |
| `confirm_stock_receipt` | p_receipt_id | Phiếu confirmed/repeated; cộng tồn tối đa một lần |
| `get_stock_operations` / `get_stock_operation` | Bộ lọc hoặc ID phiếu | Danh sách/chi tiết xuất, điều chỉnh và lịch sử trước-sau |
| `search_stock_operation_skus` | p_branch_id, p_search | SKU và số tồn/đang giữ/có thể xuất theo quyền |
| `create_stock_operation` | p_branch_id, p_kind, p_items, p_request_id, p_reason | document/repeated; draft có lý do, chưa đổi tồn |
| `confirm_stock_operation` | p_operation_id | document/repeated; kiểm tra phần chưa giữ, xác nhận nguyên tử một lần |
| `get_order_print_document` | p_order_id, p_document_type=sale/receipt | Dữ liệu chứng từ, line_total; kiểm tra phạm vi, số tiền và điều kiện biên nhận |
| `get_admin_support_inbox` | branch/scope/status/handler/search/limit/offset | total/unread_messages/items theo quyền, Hỏi chung hiển thị rõ |
| `get_admin_support_thread` | conversation_id, before_at/before_id, limit | conversation/messages/has_more; cursor tin cũ ổn định |
| `send_admin_support_message` | conversation_id, body, request_id | Tin trong chat cũ; gửi lại cùng khóa không trùng |
| `get_admin_inventory` | p_branch_id, p_limit, p_offset, p_search, p_stock_filter, p_sale_filter | total/items/totals/generated_at; tồn thực tế, đang giữ, có thể bán |

Các hàm chỉ cấp EXECUTE cho authenticated và vẫn kiểm tra role/scope bên trong SECURITY DEFINER với search_path cố định. API danh mục và hợp đồng lưu nhiều bảng được mô tả trong [tài liệu sản phẩm](QUAN_LY_SAN_PHAM.md).

`completed_value` là tổng total_amount của đơn completed/delivered, gồm phí giao hàng; không phải doanh thu đã đối soát thanh toán. Giao diện thực không có số liệu mẫu.

## Chạy và xác minh

```powershell
cd frontend
npm run web -- --port 8086
# Mở http://localhost:8086/admin/login

npm run test:admin
npm run test:admin:products
npm run test:admin:inventory
npm run test:admin:orders
npm run test:admin:receipts
npm run test:admin:stock-operations
npm run test:admin:documents
npm run test:admin:support
npm run test:admin:integration
# Chỉ đọc Supabase thật; exit 1 nếu phát hiện trái quyền:
npm run check:admin:live
npm test
npm run lint -- --no-cache
npm run typecheck
.\node_modules\.bin\expo.cmd export --platform web --output-dir .expo/admin-export
```

Tổng suite **250/250 đạt**; lint, TypeScript và export web đạt. Các bài SQL chạy migration 01–25 trên PostgreSQL nhúng PGlite, mô phỏng role và auth.uid(), không gọi Supabase thật.

Edge đã thử trên bản production cục bộ bằng Supabase fixture: đăng nhập, giữ phiên/đăng xuất, Admin toàn hệ thống/lọc chi nhánh, nhân viên đúng phạm vi, chi nhánh giả, đổi phân công/hạ quyền, khách bị từ chối; cùng các luồng sản phẩm/SKU/ảnh và tồn kho (bộ lọc, tổng nhiều trang, phản hồi cũ đến trễ, lỗi/thử lại). Luồng đơn hàng kiểm tra pickup/delivery, hủy/giao thất bại có lý do, mất phản hồi sau khi xử lý thành công, thử lại cùng UUID không trùng, xung đột trạng thái, quyền chi nhánh và màn hình 390 px. Ảnh và result.json trong `frontend/.expo/admin-qa/`, `frontend/.expo/admin-product-qa/` `frontend/.expo/admin-inventory-qa/` và `frontend/.expo/admin-order-qa/` và `frontend/.expo/admin-receipt-qa/` và `frontend/.expo/admin-stock-operation-qa/` và `frontend/.expo/admin-document-qa/` và `frontend/.expo/admin-support-qa/` là bằng chứng cục bộ, không commit.

Luồng nhập kho đã thử lập nhiều SKU, xác nhận, mất phản hồi sau commit, thử lại giữ nguyên UUID/ID phiếu, đối chiếu tồn, giới hạn chi nhánh và 390 px. Phiếu cũ giữ tên/SKU/người/thời điểm khi danh mục hoặc profile đổi.

Luồng xuất/điều chỉnh đã thử lý do/số lượng bắt buộc, điều chỉnh hai dấu, chặn khi giữ hàng tăng sau lập, mất phản hồi/gửi lại không trừ lặp, lịch sử trước-sau, quyền chi nhánh và 390 px.

Chứng từ đã thử xem trước, kiểm tra lại quyền trước in, chặn biên nhận chưa trả tiền, dữ liệu tiền không khớp, HTML injection và 390 px. PDF pickup/delivery đã được đọc lại đối chiếu; mẫu 65 dòng có 5 trang và tiêu đề bảng lặp. Chưa thử máy in vật lý.

Hộp thư đã thử danh sách 30 cuộc, Hỏi chung/chi nhánh, tìm/lọc/phân trang, tải đủ 72 tin cũ, trả lời/đọc/trả AI/đóng, mất phản hồi gửi lại chỉ một tin và thông báo, polling, 390 px, đổi phân công xóa draft và thu hồi quyền lúc gửi. Chưa xác minh Realtime trên Supabase thật.

Web dùng lịch sử trình duyệt khi mở trực tiếp; root anchor cửa hàng chỉ áp dụng native để tránh render thêm màn cửa hàng dưới trang quản trị trong HTML tĩnh. Host tĩnh cần xử lý đường dẫn động cho chi tiết đơn, `/admin/orders/:id/print`, các phiếu kho, `/admin/inbox/:id` và chỉnh sửa sản phẩm. Backend thật còn cần áp dụng các migration và kiểm tra bằng tài khoản được cấp.

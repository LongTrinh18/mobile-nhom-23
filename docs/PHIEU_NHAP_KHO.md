# Lập và xác nhận phiếu nhập kho

Cập nhật ngày 06/12/2026. Module dùng tồn kho của B, quyền Admin/manager từ migration 18, và [migration 22](../database/migrations/22_stock_receipts.sql). Quy trình mới tách lập phiếu khỏi xác nhận để đáp ứng điều kiện chỉ cộng tồn khi xác nhận.

Nghiệp vụ giảm hoặc điều chỉnh tồn dùng [phiếu xuất/điều chỉnh](XUAT_KHO_VA_DIEU_CHINH_TON.md) từ migration 23; không sửa phiếu nhập đã xác nhận.

## Trang và quyền

| Trang | Thao tác |
|---|---|
| `/admin/receipts` | Tìm mã phiếu/SKU/người lập/ghi chú, lọc trạng thái và chi nhánh, phân trang 25 phiếu |
| `/admin/receipts/new` | Chọn chi nhánh, tìm SKU, thêm/gỡ dòng trước khi lưu, nhập số lượng và ghi chú, lưu phiếu chờ xác nhận |
| `/admin/receipts/:id` | Đối chiếu SKU/số lượng, người/thời điểm lập và xác nhận; xác nhận nhập kho |

Admin lập/xác nhận/xem phiếu mọi chi nhánh. Nhân viên (`manager`) chỉ dùng chi nhánh được phân công và đang hoạt động. Backend lấy `auth.uid()`, profile và phạm vi mỗi yêu cầu; không tin branch_id từ URL hoặc frontend. Khách, manager chưa phân công, người thiếu profile hoặc chi nhánh bị đóng đều bị chặn. Truy vấn REST trực tiếp trên cả phiếu và dòng phiếu có RLS tương ứng.

Admin chọn chi nhánh hoạt động khi lập phiếu; nhân viên không đổi chi nhánh trong form. Đổi người dùng/phân công/phạm vi loại bỏ bản nhập và phản hồi cũ. Tìm SKU tối đa 30 kết quả mỗi lần; có thể tìm lại để thêm SKU khác.

## Lập phiếu

Một phiếu có 1–100 SKU khác nhau, số lượng nguyên dương tối đa 2.147.483.647 mỗi SKU; ghi chú tối đa 1000 ký tự. Chỉ nhận SKU và sản phẩm đang kinh doanh, chi nhánh đang hoạt động. Số lượng vượt giới hạn tồn thực sau khi cộng sẽ bị từ chối tại database.

Khi lưu, backend tạo `stock_receipts` trạng thái `draft`, mã tự tăng `PN-...`, người lập, tên/vai trò người lập và thời điểm server. Mỗi `stock_receipt_items` lưu variant_id, số lượng và snapshot tên sản phẩm/SKU/màu/size. **Không tạo dòng inventory hoặc cộng tồn ở bước này.**

UUID lập phiếu gắn với người thao tác và nội dung chuẩn hóa: chi nhánh, ghi chú đã trim, các dòng SKU được sắp xếp. Gửi lại cùng UUID/nội dung trả phiếu đã lập (`repeated=true`); đổi nội dung/người thao tác với cùng UUID bị `RECEIPT_REQUEST_CONFLICT`. Khi mất phản hồi, frontend khóa bản nhập và giữ nguyên UUID để thử lại; cũng có thể mở danh sách tìm phiếu.

Phiếu đã lưu giữ nguyên nội dung và snapshot. Phiên bản này chưa có sửa/hủy/xóa phiếu; nếu nhập sai, không xác nhận phiếu đó và lập phiếu đúng. Các dòng chọn trong form vẫn sửa/gỡ được trước khi lưu.

## Xác nhận và chống cộng lặp

Sau khi kiểm đếm hàng thực nhận, người có quyền mở phiếu và bấm **Xác nhận nhập kho**, kiểm tra hộp xác nhận rồi gửi.

Backend khóa dòng phiếu bằng `FOR UPDATE`. Nếu phiếu đã `confirmed`, trả lại phiếu hiện tại với `repeated=true`; không cộng thêm hoặc đổi người/thời điểm xác nhận. Cơ chế này dùng ID phiếu, có hiệu lực cả khi hai thiết bị hoặc hai người có quyền cùng xác nhận.

Với phiếu draft, backend kiểm tra lại chi nhánh và SKU/sản phẩm đang hoạt động; khóa các dòng danh mục để tránh thay đổi trạng thái giữa lúc xác nhận. Từng SKU được xử lý theo thứ tự cố định:

- Có dòng kho: cộng vào `inventory.quantity`, giữ nguyên `reserved_quantity`.
- Chưa có dòng kho: tạo dòng với lượng thực tế bằng số nhập và đang giữ bằng 0.
- Lưu trạng thái confirmed, người/tên/vai trò/thời điểm xác nhận do server cung cấp.

Mọi thay đổi nằm trong **một transaction**. Lỗi ở bất kỳ dòng nào, gồm tràn số hoặc SKU ngừng bán, hoàn tác toàn bộ cộng tồn và giữ phiếu draft. Không cho client tự ghi bảng phiếu/dòng phiếu hoặc inventory. Trigger chặn sửa/xóa nội dung phiếu; chỉ cho chuyển draft → confirmed kèm thông tin xác nhận.

Sau khi xác nhận, màn tồn kho đọc số mới khi mở hoặc bấm Làm mới. Khi mất phản hồi sau commit, nút **Thử lại xác nhận** gửi lại đúng ID phiếu và không cộng trùng. Tải lại phiếu vẫn thấy trạng thái server, tên và thời điểm xác nhận ban đầu.

## API/database

| RPC | Đầu vào | Kết quả |
|---|---|---|
| `get_stock_receipts` | p_branch_id, p_limit=25, p_offset=0, p_search, p_status | total/items, số SKU và tổng số lượng mỗi phiếu |
| `get_stock_receipt` | p_receipt_id | Phiếu, snapshot items và thông tin thao tác |
| `search_receiving_skus` | p_branch_id, p_search | SKU đang kinh doanh, tối đa 30 dòng; gồm cả SKU chưa có tồn |
| `create_stock_receipt` | p_branch_id, p_items JSON array, p_request_id UUID, p_note | receipt/repeated, không cộng tồn |
| `confirm_stock_receipt` | p_receipt_id | receipt/repeated, cộng tồn nguyên tử tối đa một lần |

`p_items` có dạng `[{"variant_id":"<UUID>","quantity":5}]`. Các hàm SECURITY DEFINER có search_path cố định, chỉ cấp EXECUTE cho authenticated và kiểm tra quyền bên trong; helper không cấp cho client. Phiếu và dòng phiếu không cấp INSERT/UPDATE/DELETE/TRUNCATE; mã phiếu không cấp quyền sequence cho client. Không có xóa vật lý SKU đã được tham chiếu.

**Thay đổi so với restock cũ của B:** RPC `restock(uuid,uuid,int)` giữ chữ ký nhưng nay kiểm tra quyền rồi báo `RECEIPT_REQUIRED`, không cộng tồn trực tiếp. Adapter cũ được đánh dấu deprecated và không có màn hình hiện tại sử dụng. Client tích hợp cũ cần chuyển sang hai RPC lập/xác nhận; không được tự động gọi xác nhận ngay sau lập. Không tạo phiếu giả cho những lần nhập trước migration vì dữ liệu cũ không lưu đủ người/thời điểm.

## Triển khai và kiểm tra

1. Chạy các migration còn thiếu theo [database/README.md](../database/README.md) đến 21, rồi chạy toàn bộ `22_stock_receipts.sql` trong Supabase SQL Editor bằng tài khoản quản trị database.
2. Cập nhật frontend cùng migration 22; menu **Nhập kho** mở module mới. Backend thiếu migration sẽ báo chưa cấu hình.
3. Nếu chạy lại các migration cũ thay API/policy, áp dụng lại 18 → 19 → 20 → 21 → 22 → 23 → 24 → 25 đúng thứ tự để không mở lại restock cộng trực tiếp.

```powershell
cd frontend
npm run test:admin:receipts
npm test
npm run lint -- --no-cache
npm run typecheck
.\node_modules\.bin\expo.cmd export --platform web --output-dir .expo/admin-export
```

14 kiểm thử phiếu nhập dùng PostgreSQL nhúng PGlite, migration 01–22 và adapter frontend: draft không cộng tồn, xác nhận nhiều SKU, dòng kho mới, giữ nguyên số đang giữ, xác nhận lặp, UUID lập phiếu, payload giả/sai/trùng, hoàn tác khi lỗi ở SKU sau, SKU/chi nhánh đóng, RLS, ghi trực tiếp/hàm cũ, phân trang/tìm kiếm, snapshot, đổi phân công/thu hồi quyền, chạy lại migration và chuyển hướng đăng nhập an toàn.

Tổng suite **250/250 đạt** (cục bộ; [Supabase thật còn lỗi quyền tồn kho](KIEM_TRA_TICH_HOP_VA_PHAN_QUYEN_2026-12-07.md)); lint, TypeScript và export web đạt. Edge chạy bản production cục bộ bằng fixture Supabase: lập nhiều SKU, kiểm tra số lượng, mất phản hồi sau lập và xác nhận, thử lại không tạo phiếu/cộng tồn trùng, hủy hộp xác nhận, reload sau nhập, đối chiếu màn tồn kho, chặn phiếu ngoài chi nhánh, khóa chi nhánh nhân viên, đổi phân công/thu hồi quyền và màn 390 px. Không có JavaScript page errors. Bằng chứng cục bộ ở `frontend/.expo/admin-receipt-qa/`, không commit.

Kiểm thử dùng database nhúng một kết nối và fixture trình duyệt, chưa kiểm chứng cạnh tranh giữa nhiều kết nối trên Supabase thật. Chưa áp dụng migration hoặc ghi dữ liệu hệ thống thật; cần triển khai và kiểm tra bằng tài khoản được cấp trước khi sử dụng.

# Quản lý và xử lý đơn hàng

Cập nhật ngày 06/12/2026. Màn hình `/admin/orders` và `/admin/orders/:id`, dùng schema, quy trình tồn kho/COD của B trong migration 05, 06, 09, 10; quyền chi nhánh từ migration 18 và snapshot sản phẩm từ migration 19. [Migration 21](../database/migrations/21_order_processing.sql) bổ sung API xử lý và lịch sử.

Xem [phiếu bán hàng và biên nhận](PHIEU_BAN_HANG_VA_BIEN_NHAN.md) từ nút Phiếu bán / Biên nhận trong chi tiết đơn; dùng migration 24, in/lưu PDF theo giá lúc mua và quyền chi nhánh.

## Màn hình và thao tác

- Danh sách tìm theo mã đơn, tên hoặc số điện thoại người nhận; lọc trạng thái, cách nhận và chi nhánh được phép. Tổng kết quả được tính sau khi lọc, trước phân trang; 25 đơn mỗi trang.
- Chi tiết hiển thị người nhận, ghi chú, sản phẩm/SKU/màu/size theo snapshot, số lượng, đơn giá, giảm giá, phí giao và tổng tiền/COD.
- Nhận tại cửa hàng: tên, địa chỉ, điện thoại chi nhánh và hạn nhận hàng. Giao hàng: địa chỉ nhận và thời điểm bắt đầu giao.
- Thao tác lấy từ backend theo trạng thái/cách nhận, có bước xác nhận. Hủy hoặc giao thất bại bắt buộc lý do 3–1000 ký tự. Hoàn tất nhận/giao yêu cầu xác nhận khách đã nhận hàng và thanh toán COD.
- Lịch sử hiển thị trạng thái trước/sau, thời gian Việt Nam, tên/vai trò người xử lý, lý do; không có thao tác sửa/xóa.

## Trạng thái hợp lệ

Giữ luồng nghiệp vụ của B, không cho nhảy bước hoặc chuyển giữa hai cách nhận.

| Cách nhận | Luồng chính | Nhánh kết thúc |
|---|---|---|
| Cửa hàng (`pickup`) | `pending → confirmed → ready_for_pickup → completed` | `pending/confirmed/ready_for_pickup → cancelled` |
| Giao hàng (`delivery`) | `pending → confirmed → shipping → delivered` | `pending/confirmed → cancelled`; `shipping → delivery_failed` |

Các trạng thái kết thúc không có thao tác tiếp. `expired` do job hết hạn nhận tại cửa hàng xử lý; nhân viên không tự đặt trạng thái này. Job hủy đơn pending quá 24 giờ vẫn hoạt động.

Việc đổi trạng thái gọi lại hàm nghiệp vụ `_apply_order_status` của B trong cùng transaction:

| Thao tác | Tồn kho và thanh toán |
|---|---|
| Hủy/hết hạn | Giải phóng lượng đang giữ, không trừ tồn thực |
| Sẵn sàng nhận tại cửa hàng | Đặt hạn nhận 3 ngày |
| Hoàn tất nhận tại cửa hàng | Trừ tồn thực và lượng đang giữ; ghi nhận COD đã trả |
| Bắt đầu giao | Trừ tồn thực và lượng đang giữ, lưu thời điểm giao |
| Giao thành công | Ghi nhận COD đã trả; không trừ tồn lần nữa |
| Giao thất bại | Hoàn tồn thực một lần; không hoàn lượng giữ đã giải phóng |

Thông báo trạng thái hiện hữu tiếp tục chạy qua trigger. Chưa bổ sung đổi trả/hoàn tiền, tích hợp đơn vị vận chuyển hoặc đối soát thanh toán.

## Quyền và lịch sử

Admin xem và xử lý mọi chi nhánh. Nhân viên (`manager`) chỉ được đọc/xử lý đơn của chi nhánh đang được phân công và đang hoạt động. Backend kiểm tra `auth.uid()` và profile mỗi yêu cầu, kể cả khi JWT cũ vẫn còn hạn. Khách không dùng API quản trị. Đơn ngoài phạm vi trả `ORDER_NOT_FOUND`, kể cả đơn do chính nhân viên đặt ở chi nhánh khác.

Bảng mới `order_status_history` chỉ cho authenticated đọc qua RLS đúng quyền. Quyền đọc dựa trên **chi nhánh hiện tại của đơn**, không dựa trên chi nhánh lưu trong dòng lịch sử; nếu backend chuyển chi nhánh, chi nhánh cũ mất quyền đọc ngay. UI hiện chưa có thao tác chuyển chi nhánh. Không cấp INSERT/UPDATE/DELETE/TRUNCATE lịch sử cho client; trigger cũng chặn sửa/xóa từng dòng.

Trigger ghi lịch sử cùng transaction khi tạo đơn hoặc đổi trạng thái, gồm cả hủy từ ứng dụng khách và job tự động. Tên/vai trò người xử lý được chụp tại thời điểm thao tác để giữ nguyên khi profile thay đổi. Đơn tồn tại trước nâng cấp chỉ được tạo một mốc “Trạng thái ghi nhận khi bắt đầu lưu lịch sử”; không suy diễn những bước trước đó.

## API và xử lý đồng thời

| RPC | Hợp đồng |
|---|---|
| `get_admin_orders(p_branch_id, p_limit, p_offset, p_status, p_search, p_fulfillment_type)` | `{total, items}`; tìm literal không phân biệt hoa thường theo mã/tên/điện thoại; cách nhận null/pickup/delivery; tối đa 100 dòng |
| `get_admin_order(p_order_id)` | Chi tiết, snapshot items, thông tin chi nhánh, `history[]`, `allowed_transitions[]` |
| `transition_order(p_order_id, p_expected_status, p_new_status, p_request_id, p_reason)` | `{order, repeated}`; request_id là UUID bắt buộc; reason mặc định null |

Các tham số danh sách có giá trị mặc định; lời gọi cũ 5 tham số vẫn dùng được. Migration bỏ chữ ký cũ trước khi tạo chữ ký 6 tham số để không gây nhập nhằng PostgREST. `update_order_status(uuid,text,text)` vẫn dùng cho ứng dụng khách, giữ quy tắc khách hủy đơn của mình ở pending/confirmed và lý do tùy chọn; nay có lịch sử và kiểm tra phạm vi nhân viên. Các hàm nội bộ không cấp EXECUTE cho client.

API xử lý khóa dòng đơn (`FOR UPDATE`), so trạng thái dự kiến rồi mới đổi trạng thái. Hai nhân viên mở cùng đơn: người gửi sau với trạng thái cũ nhận `ORDER_CONFLICT` và phải tải lại. Mỗi thao tác có một UUID; gửi lại đúng UUID/nội dung/người xử lý trả đơn hiện tại và `repeated=true`, không trừ/hoàn kho, gửi thông báo hoặc thêm lịch sử lần nữa. Dùng lại mã với nội dung/người xử lý khác bị `REQUEST_CONFLICT`.

Giao diện giữ nguyên mã và nội dung khi phản hồi bị mất, khóa chỉnh sửa và cho thử lại cùng thao tác. Khóa bấm kép, bỏ phản hồi khi rời màn hình/đổi phạm vi; xung đột yêu cầu tải trạng thái mới. Frontend chưa nâng cấp backend sẽ báo thiếu cấu hình quy trình, không hiểu nhầm đơn là đã kết thúc.

## Cài đặt và xác minh

1. Áp dụng các migration còn thiếu đúng [thứ tự](../database/README.md) đến 20, rồi chạy toàn bộ `21_order_processing.sql` trong Supabase SQL Editor bằng tài khoản quản trị database.
2. Cập nhật frontend cùng migration 21. Nếu chạy lại migration cũ thay API/chính sách, áp dụng lại 18 → 19 → 20 → 21 → 22 → 23 → 24 → 25 theo thứ tự để giữ API phiếu kho và bản in mới nhất.
3. Kiểm tra bằng tài khoản Admin và hai nhân viên thuộc hai chi nhánh, cả danh sách/chi tiết/lịch sử và yêu cầu đổi trạng thái trực tiếp. Không dùng service_role key ở frontend.

```powershell
cd frontend
npm run test:admin:orders
npm test
npm run lint -- --no-cache
npm run typecheck
.\node_modules\.bin\expo.cmd export --platform web --output-dir .expo/admin-export
```

14 kiểm thử mới dùng PostgreSQL nhúng PGlite với migration 01–21 và adapter frontend: toàn bộ đồ thị trạng thái, tồn kho/COD, nguyên tử, lý do, chống thao tác trùng, xung đột, RLS, nhân viên sở hữu đơn ngoài chi nhánh, chuyển phân công/thu hồi quyền, phạm vi lịch sử theo chi nhánh hiện tại, snapshot người xử lý, hủy từ khách/job, backfill và chạy lại migration.

Tổng suite **250/250 đạt** (cục bộ; [Supabase thật còn lỗi quyền tồn kho](KIEM_TRA_TICH_HOP_VA_PHAN_QUYEN_2026-12-07.md)); lint, TypeScript và export web đạt. Edge trên bản production cục bộ dùng fixture Supabase kiểm tra tìm/lọc/phân trang, cả hai cách nhận, hủy/giao thất bại có lý do, xác nhận trước khi gửi, mất phản hồi sau khi server đã xử lý, thử lại cùng UUID, tải lại khi xung đột, manager bị chặn đơn ngoài phạm vi/thu hồi quyền, giao diện 390 px. Không có JavaScript page errors. Bằng chứng ở `frontend/.expo/admin-order-qa/`, không commit.

Chưa áp dụng migration lên Supabase thật hoặc kiểm tra bằng tài khoản thật; cần thực hiện các bước cài đặt ở trên để tính năng hoạt động với dữ liệu hệ thống.

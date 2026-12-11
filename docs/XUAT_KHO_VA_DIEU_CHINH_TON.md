# Xuất kho và điều chỉnh tồn có lịch sử

Cập nhật ngày 06/12/2026. Menu **Xuất / điều chỉnh**, các trang `/admin/stock-operations`, `/admin/stock-operations/new`, `/admin/stock-operations/:id`. [Migration 23](../database/migrations/23_stock_operations.sql) dùng schema inventory của B, quyền chi nhánh từ migration 18 và quy trình lập/xác nhận tương tự phiếu nhập.

## Quy trình

1. Chọn chi nhánh và loại phiếu **Xuất kho** hoặc **Điều chỉnh tồn**.
2. Nhập lý do 3–1000 ký tự, chọn 1–100 SKU khác nhau và số lượng từng dòng.
3. Lưu phiếu chờ xác nhận: có mã `PK-...`, snapshot SKU và người/thời điểm lập; chưa thay đổi inventory.
4. Kiểm tra chi tiết, xác nhận phiếu. Backend kiểm tra lại quyền và tồn hiện tại, thay đổi kho và lưu lịch sử trong cùng transaction.
5. Xem người/thời điểm xác nhận, lý do, mức tăng/giảm, tồn trước/sau và lượng đang giữ tại thời điểm xác nhận.

Phiếu xuất dùng **số lượng dương trên giao diện**, backend nhận delta âm. Điều chỉnh dùng số có dấu: `+5` tăng 5, `-3` giảm 3; không phải gán lại tồn bằng kết quả kiểm đếm. Mỗi dòng là số nguyên khác 0, trị tuyệt đối không quá 2.147.483.647. Không đổi `reserved_quantity`.

Module này phục vụ xuất vận hành và điều chỉnh thực tế. Đơn bán hàng tiếp tục xuất/hoàn kho qua luồng xử lý đơn của B; không lập thêm phiếu xuất thủ công cho cùng lần giao đơn. Phiếu nhập vẫn dùng module riêng. Lịch sử mới ghi các phiếu xuất/điều chỉnh, không tự tạo lịch sử cho các biến động cũ hoặc hợp nhất lịch sử đơn/phiếu nhập.

## Giới hạn giảm tồn

`Có thể xuất/giảm = Tồn thực tế − Đang giữ`.

| Tồn thực tế | Đang giữ | Yêu cầu | Kết quả |
|---|---|---|---|
| 12 | 5 | Xuất 8 | Từ chối; còn tối đa 7 chưa giữ |
| 12 | 5 | Xuất 7 | Tồn còn 5; đang giữ vẫn 5 |
| 12 | 5 | Điều chỉnh -8 | Từ chối |
| 12 | 5 | Điều chỉnh +3 | Tồn thành 15; đang giữ vẫn 5 |

Backend khóa dòng phiếu bằng `FOR UPDATE`, sau đó khóa inventory theo thứ tự SKU cố định. Đơn hàng đặt/giữ/giao và các phiếu khác dùng cùng các dòng tồn: số lượng được kiểm tra trên dữ liệu sau khi lấy khóa, không tin số frontend đã hiển thị. Nếu đang giữ tăng sau lúc lập phiếu, xác nhận có thể bị từ chối.

Không có dòng kho thì xem như tồn 0: xuất/điều chỉnh giảm bị từ chối; điều chỉnh tăng tạo dòng kho đang giữ bằng 0. Tổng sau điều chỉnh phải nằm trong phạm vi integer và không thấp hơn lượng đang giữ. Lỗi ở SKU sau hoàn tác cả thay đổi inventory và lịch sử của mọi SKU trước đó; phiếu vẫn chờ xác nhận.

Cho phép xuất/điều chỉnh hàng đã ngừng kinh doanh để xử lý hàng vật lý còn tồn. Bộ chọn SKU hiển thị trạng thái kinh doanh và tồn riêng. **Có thể xuất** khác số **Có thể bán**: số có thể bán bằng 0 khi ngừng kinh doanh, nhưng hàng chưa giữ vẫn có thể xuất vận hành có lý do. Chi nhánh phải đang hoạt động lúc lập/xác nhận.

## Chống xử lý lặp và bảo toàn phiếu

- Lập phiếu nhận UUID, gắn với người thao tác và nội dung chuẩn hóa: chi nhánh, loại, lý do trim và các dòng SKU/delta sắp xếp. Gửi lại đúng nội dung trả phiếu đã có; đổi nội dung/người thao tác cùng UUID bị `STOCK_DOCUMENT_REQUEST_CONFLICT`.
- Xác nhận dùng chính ID phiếu. Dưới khóa dòng, phiếu confirmed trả `repeated=true` mà không đổi tồn, thêm lịch sử hoặc ghi đè người/thời điểm xác nhận. Có hiệu lực khi gửi lại từ thiết bị/người có quyền khác.
- Khi mất phản hồi, frontend giữ nguyên UUID lập phiếu hoặc ID xác nhận, khóa bấm kép và cho thử lại. Mở lại phiếu đọc trạng thái server.
- Phiếu đã lập giữ nguyên nội dung; chưa có sửa/hủy/xóa phiếu trong phiên bản này. Phiếu sai chưa xác nhận thì giữ chờ và lập phiếu đúng. Sai lệch sau xác nhận cần phiếu điều chỉnh mới, ghi rõ lý do/mã phiếu liên quan.
- Client không có INSERT/UPDATE/DELETE/TRUNCATE trên bảng phiếu, dòng phiếu hoặc hiệu ứng tồn. Trigger chặn sửa/xóa; header chỉ được chuyển draft → confirmed, giữ nguyên nội dung. Không mở API chỉnh tồn trực tiếp.

## Lịch sử và quyền

| Bảng | Dữ liệu |
|---|---|
| `stock_operations` | Mã, loại, chi nhánh, lý do; người/tên/vai trò/thời điểm lập và xác nhận; trạng thái |
| `stock_operation_items` | SKU, tên/màu/size snapshot và delta yêu cầu |
| `stock_operation_effects` | Mỗi SKU một dòng: tồn trước, tồn sau, delta và lượng đang giữ khi xác nhận |

Lịch sử hiệu ứng liên kết đúng dòng phiếu bằng khóa ngoại kép; chỉ phát sinh cùng transaction xác nhận. Tên/SKU và người xử lý được lưu snapshot để không thay đổi khi sửa danh mục/profile. Thời gian do server ghi và hiển thị UTC+7.

Admin xem/lập/xác nhận toàn hệ thống. Nhân viên manager chỉ dùng chi nhánh được phân công đang hoạt động. Backend kiểm tra `auth.uid()` và profile mỗi yêu cầu, kể cả JWT cũ còn hạn. RLS bảo vệ cả ba bảng; đơn vị khác không đọc được lịch sử/dòng phiếu qua REST trực tiếp. Đổi chi nhánh hoặc thu hồi quyền có hiệu lực với yêu cầu tiếp theo; UI bỏ bản nhập/phản hồi cũ.

Danh sách tìm mã phiếu, SKU, người lập hoặc lý do; lọc loại/trạng thái/chi nhánh và phân trang 25 dòng. Màn chi tiết giữ nguyên lý do, snapshot và số trước/sau để đối chiếu; không có nút sửa/xóa phiếu đã xác nhận.

## API

| RPC | Đầu vào | Kết quả |
|---|---|---|
| `get_stock_operations` | p_branch_id, p_limit=25, p_offset=0, p_search, p_status, p_kind | total/items, tối đa 100 dòng; lọc trước đếm/phân trang |
| `get_stock_operation` | p_operation_id | Phiếu/items; tồn trước/sau và đang giữ khi xác nhận, null nếu draft |
| `search_stock_operation_skus` | p_branch_id, p_search | Tối đa 30 SKU, tình trạng kinh doanh, quantity, reserved_quantity, available_to_issue |
| `create_stock_operation` | p_branch_id, p_kind, p_items, p_request_id UUID, p_reason | document/repeated; tạo draft, chưa đổi tồn |
| `confirm_stock_operation` | p_operation_id | document/repeated; xác nhận tối đa một lần |

`p_kind` là `issue` hoặc `adjustment`. `p_items` ví dụ `[{"variant_id":"<UUID>","delta":-3}]`. Phiếu issue chỉ nhận delta âm; adjustment nhận cả hai dấu. Hàm SECURITY DEFINER có search_path cố định và kiểm tra scope bên trong; helper không cấp EXECUTE cho client. Lỗi ngoài quyền trả `STOCK_DOCUMENT_NOT_FOUND`; thiếu lượng chưa giữ trả `INSUFFICIENT_FREE_STOCK`.

## Triển khai và xác minh

1. Áp dụng các migration còn thiếu theo [thứ tự database](../database/README.md) đến 22, rồi chạy toàn bộ `23_stock_operations.sql` bằng tài khoản quản trị trong Supabase SQL Editor.
2. Cập nhật frontend cùng migration; mở **Xuất / điều chỉnh**. Frontend chỉ dùng publishable key.
3. Nếu chạy lại migration cũ thay hàm/policy, áp dụng lại 18 → 19 → 20 → 21 → 22 → 23 → 24 → 25 theo thứ tự.

```powershell
cd frontend
npm run test:admin:stock-operations
npm test
npm run lint -- --no-cache
npm run typecheck
.\node_modules\.bin\expo.cmd export --platform web --output-dir .expo/admin-export
```

17 kiểm thử mới chạy migration 01–23 trên PostgreSQL nhúng PGlite cùng adapter: draft không đổi tồn; xuất đúng phần chưa giữ; giữ hàng thay đổi sau lập; điều chỉnh hai dấu; hàng ngừng kinh doanh; kho chưa có; chống lặp; hai phiếu cùng muốn dùng lượng tồn; lỗi ở SKU sau/tràn số hoàn tác toàn bộ; lý do/payload giả/trùng; RLS cả ba bảng; chặn ghi/sửa/xóa/truncate; snapshot; chạy lại migration; API và điều hướng an toàn.

Tổng suite **250/250 đạt** (cục bộ; [Supabase thật còn lỗi quyền tồn kho](KIEM_TRA_TICH_HOP_VA_PHAN_QUYEN_2026-12-07.md)); lint, TypeScript và export web đạt. Edge chạy production cục bộ với fixture Supabase đã thử: số lượng và lý do bắt buộc, nhiều SKU, mất phản hồi sau lập/xác nhận, thử lại không trừ lặp, hủy hộp xác nhận, tăng lượng đang giữ trước xác nhận bị chặn, điều chỉnh tăng/giảm, lịch sử trước-sau, lọc danh sách, reload, quyền chi nhánh, thu hồi/đổi phân công và giao diện 390 px. Không có JavaScript page errors. Bằng chứng ở `frontend/.expo/admin-stock-operation-qa/`, không commit.

Chưa áp dụng migration hoặc ghi dữ liệu lên Supabase thật. Kiểm thử SQL dùng một kết nối PGlite, chưa kiểm chứng cạnh tranh nhiều kết nối trên Supabase thật; cần kiểm tra tích hợp sau khi triển khai.

# Kiểm tra tích hợp và phân quyền — 07/12/2026

**Chưa đạt nghiệm thu trên Supabase thật.** Kiểm tra chỉ đọc lúc 17:56 (UTC+7) phát hiện khách chưa đăng nhập vẫn đọc được một dòng `inventory`, gồm tồn thực tế và đang giữ. Kiểm thử mã nguồn cục bộ đạt **250/250**, giao diện đạt **8/8 bộ**, lint/TypeScript/export web đạt. Kết quả cục bộ không xác nhận backend đang triển khai đã có cùng migration.

## Lỗi cần xử lý trước nghiệm thu

| Kiểm tra trên Supabase đang cấu hình | Quan sát | Đánh giá |
|---|---|---|
| GET `inventory?select=branch_id,variant_id,quantity,reserved_quantity&limit=1`, chỉ có public key, không có phiên đăng nhập | HTTP 200, trả về 1 dòng | Không đạt: lộ tồn nội bộ |
| GET `branches` và `v_inventory_available`, limit=0 | HTTP 200 | Endpoint công khai phản hồi; chưa đối chiếu số liệu thật |
| 7 RPC đọc quản trị: context, sản phẩm, đơn, tồn, nhập, xuất/điều chỉnh, hộp thư | HTTP 404 / PGRST202 với khách chưa đăng nhập | Không thấy dữ liệu quản trị qua các lời gọi này; cần kiểm tra lại bằng tài khoản thật |

PGRST202 ở phiên chưa đăng nhập **không đủ để kết luận migration chưa được áp dụng**. Chưa xác minh quyền của Admin/manager trên Supabase thật vì môi trường hiện có chỉ chứa cấu hình công khai, không có tài khoản thử hoặc quyền quản trị database.

Không ghi, sửa, xóa dữ liệu hoặc gửi tin nhắn trên hệ thống thật. Chỉ yêu cầu tối đa một dòng tồn; không ghi giá trị dòng trả về, URL dự án, khóa hoặc thông tin khách hàng vào báo cáo/log.

## Phạm vi và bằng chứng

| Lớp kiểm tra | Cách thực hiện | Kết quả |
|---|---|---|
| Toàn bộ kiểm thử tự động | `cd frontend; npm test` | 250 đạt, 0 lỗi, 0 bỏ qua |
| Tích hợp xuyên chức năng mới | `npm run test:admin:integration` | 9 bài; PostgreSQL nhúng PGlite, dữ liệu giả lập |
| Kiểm tra mã | Lint không cache, TypeScript | Đạt |
| Đóng gói web | Expo export production vào `.expo/admin-export` | Đạt |
| Trình duyệt Edge | 8 bộ trên export production, Supabase fixture | Đạt; không có JavaScript page errors |
| Supabase thật, chỉ đọc | `npm run check:admin:live` | Exit 1: phát hiện lỗi phân quyền anonymous |

PGlite chạy SQL/RPC/RLS thật của repository, mô phỏng `auth.uid()` và role. Bộ tích hợp mới dựng schema 01–16 rồi chạy [gói nâng cấp 17–25](../database/deploy/17_25_admin_workspace.sql); các suite chuyên biệt vẫn kiểm tra từng migration. Trình duyệt dùng backend fixture để thử UI và tình huống lỗi, không chứng minh trạng thái database thật.

8 bộ Edge gồm đăng nhập/phân quyền, sản phẩm/ảnh, tồn kho, xử lý đơn, nhập kho, xuất/điều chỉnh, phiếu bán/biên nhận và hộp thư. Đã thử giao diện 390 px, lỗi mạng/thử lại, phản hồi cũ, thay phân công và thu hồi quyền. Lỗi HTTP cố ý trong các ca từ chối không phải JavaScript page errors.

Bằng chứng cục bộ không commit:

- `frontend/.expo/integration-qa/sql-stock-trace.json`: các mốc tồn từ cùng luồng SQL.
- `frontend/.expo/integration-qa/browser-results.json`: kết quả 8 bộ Edge.
- `frontend/.expo/integration-qa/live-anonymous-probe.json`: status/mã lỗi/số dòng; không chứa giá trị tồn.
- `frontend/.expo/admin-qa/`, `admin-product-qa/`, `admin-inventory-qa/`, `admin-order-qa/`, `admin-receipt-qa/`, `admin-stock-operation-qa/`, `admin-document-qa/`, `admin-support-qa/`: result.json và ảnh trong thư mục `.expo`.

## Đối chiếu luồng sản phẩm → đơn → kho

Một SKU được tạo qua RPC Admin, nhập kho, đặt từ giỏ, xuất/điều chỉnh, đổi danh mục, hủy và hoàn tất đơn. Các số sau là dữ liệu kiểm thử, không phải tồn thật:

| Thao tác | Tồn thực tế | Đang giữ | Có thể bán |
|---|---:|---:|---:|
| Tạo SKU; lập phiếu nhập 20 nhưng chưa xác nhận | 0 | 0 | 0 |
| Xác nhận phiếu nhập hai lần | 20 | 0 | 20 |
| Checkout giỏ 2 sản phẩm | 20 | 2 | 18 |
| Xuất 19: bị chặn vì chỉ còn 18 chưa giữ | 20 | 2 | 18 |
| Xuất 3, xác nhận lại cùng phiếu | 17 | 2 | 15 |
| Điều chỉnh +5 | 22 | 2 | 20 |
| Điều chỉnh -21: bị chặn | 22 | 2 | 20 |
| Hủy đơn, gửi lại cùng request | 22 | 0 | 22 |
| Đơn mới giữ 2 | 22 | 2 | 20 |
| Ngừng kinh doanh sản phẩm/SKU | 22 | 2 | 0 |
| Đơn pickup đã giữ hàng vẫn hoàn tất một lần | 20 | 0 | 0 |

Tồn có thể bán ở dòng cuối bằng 0 vì sản phẩm vẫn đang ngừng kinh doanh; hàng vật lý còn 20. Sau đó bài thử bật bán lại để tiếp tục luồng giao hàng.

Các điều kiện đã đạt trong SQL:

- Sửa tên/SKU/size/giá/ảnh không đổi snapshot và giá lúc mua của đơn cũ. Giá cũ 100.000 × 2, giảm 20.000, tổng 180.000; đơn mới dùng giá 200.000.
- Phiếu nhập nháp không tăng tồn; xác nhận lặp không cộng hai lần. Xuất/điều chỉnh giữ nguyên hàng đã giữ; lỗi ở SKU thứ hai rollback dòng thứ nhất và lịch sử hiệu ứng.
- Hủy đơn chỉ giải phóng giữ; pickup hoàn tất trừ thực tế/giữ một lần. Delivery trừ khi chuyển shipping, giao thất bại hoàn vật lý một lần, giao thành công không trừ lại.
- Biên nhận delivery có hàng 400.000, giảm 40.000, phí 30.000, tổng 390.000 và trạng thái đã thanh toán. Đơn chưa thanh toán bị chặn biên nhận.
- Không xóa trực tiếp sản phẩm đã phát sinh giao dịch; không sửa/xóa phiếu đã xác nhận hoặc lịch sử. PDF pickup/delivery và mẫu 65 dòng đã được đọc lại; mẫu dài có 5 trang, lặp tiêu đề bảng.

## Ma trận quyền đã thử cục bộ

| Đối tượng | Danh mục quản trị | Đơn, tồn, chứng từ, phiếu kho | Thay đổi quyền |
|---|---|---|---|
| Admin | Thêm/sửa/ngừng bán | Toàn hệ thống hoặc lọc chi nhánh | Qua RPC được phép |
| Manager có chi nhánh hoạt động | Bị chặn | Chỉ chi nhánh được phân công | Không tự nâng quyền/đổi chi nhánh |
| Manager chi nhánh khác | Bị chặn | ID/URL/tham số giả bị từ chối; không lộ dòng hoặc tổng | Không được phép |
| Manager mất phân công/chi nhánh ngừng hoạt động | Bị chặn | Không có quyền workspace | Không được phép |
| Customer, thiếu profile, anonymous | Bị chặn | Không được gọi API quản trị | Không được phép |

Đã gọi RPC trực tiếp và thử ghi bảng thô, không chỉ ẩn nút giao diện. Đổi role/chi nhánh qua `set_user_role` của Admin có hiệu lực ở yêu cầu kế tiếp với cùng user: mất quyền đơn/phiếu cũ, chỉ thấy chi nhánh mới. Metadata đăng ký có `role: admin` không cấp quyền. RPC nội bộ, ghi giá đơn, ghi tồn và sửa role/branch profile đều bị chặn.

Hộp thư giữ ngoại lệ Hỏi chung theo B: manager hợp lệ cùng xem nhóm chung, hội thoại theo đơn đi theo chi nhánh hiện tại của đơn. Không dùng quyền sở hữu đơn hoặc nhân viên được gán để vượt scope; không chuyển lịch sử riêng khi khách hỏi đơn chi nhánh khác.

## Bổ sung khi chạy Android thực tế

Sau khi build/cài development build Cloud SDK 58, Trang chủ, Tôi và Đăng nhập mở được trên Pixel_10a. Danh mục trả lỗi `product_media: column product_media.is_active does not exist`; đây là cột được thêm trong migration 19, xác nhận schema thật chưa đồng bộ đầy đủ với frontend hiện tại. Chưa thử checkout hoặc thay đổi tồn thật vì danh mục chưa tải được. Xem [hướng dẫn thao tác](HUONG_DAN_KIEM_TRA_TINH_NANG.md).

## Gói xử lý và xác minh lại

1. Người có quyền quản trị database đối chiếu migration thực tế và sao lưu theo quy trình của dự án. Chuẩn bị frontend và Edge Function `shop-assistant` hiện tại dùng `v_inventory_available` trước khi siết đọc bảng tồn; client cũ đọc `inventory` trực tiếp cần được cập nhật.
2. Với database đã có đủ 01–16, xem [hướng dẫn database](../database/README.md) và áp dụng [gói SQL 17–25](../database/deploy/17_25_admin_workspace.sql) bằng chủ sở hữu database. Gói chứa đúng nguồn migration, có hash và một transaction. Nếu gặp lỗi, `ROLLBACK` trước khi thử lại.
3. Gói kiểm tra một số dấu hiệu schema nền, bật chặn nếu còn policy SELECT/ALL cho anonymous/public trên tồn hoặc quyền anonymous gọi RPC quản trị. Policy tự bổ sung cần được người quản trị xem xét; không bỏ bước kiểm tra để ép commit.
4. Chạy lại `npm run check:admin:live`: anonymous không được nhận dòng tồn; public availability vẫn phản hồi. Exit 1 là phát hiện truy cập trái quyền, exit 2 là chưa kết luận/lỗi cấu hình hoặc mạng. Exit 0 chỉ xác nhận các phép đọc anonymous này, chưa nghiệm thu quyền đã đăng nhập.
5. Dùng tài khoản Admin, manager hai chi nhánh và customer trên staging/bản sao để chạy lại các luồng sản phẩm, đặt/hủy/giao đơn, nhập/xuất/điều chỉnh, in và đổi phân công. Kiểm tra cả RPC trực tiếp, bảng thô và UI; sau triển khai kiểm tra quyền đọc trên backend thật.

Gói đã được thử nâng cấp từ schema 01–16, chạy lại không thay tồn/snapshot/lịch sử, và rollback khi cài policy công khai ngoài dự kiến trong fixture. Chưa áp dụng lên Supabase thật do môi trường không có quyền quản trị database.

Chưa thử cạnh tranh bằng nhiều kết nối PostgreSQL thật, Realtime trên Supabase thật và máy in vật lý. Kiểm thử khóa/idempotency cục bộ cùng giả lập mất phản hồi không thay thế phép thử tải đồng thời thật.

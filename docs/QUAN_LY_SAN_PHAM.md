# Quản lý sản phẩm, SKU và ảnh

Triển khai ngày 06/12/2026 trong web Cloud hiện có. Đối chiếu schema của B: `01_schema.sql`, `04_rls.sql`, `05_customer_groups.sql`, `05_delivery_schema.sql` và [thiết kế web quản trị](PHAN_RA_CHUC_NANG_VA_THIET_KE_WEB_QUAN_TRI.md).

## Màn hình và thao tác

Chỉ tài khoản `admin` có menu **Sản phẩm** và được gọi API quản lý. Nhân viên `manager`, khách hàng và người chưa đăng nhập bị backend từ chối; gõ trực tiếp đường dẫn không mở được form.

| Đường dẫn | Chức năng |
|---|---|
| `/admin/products` | Tìm tên/mã/SKU; lọc đang kinh doanh hoặc ngừng kinh doanh; xem giá, SKU, ảnh; phân trang 25 dòng |
| `/admin/products/new` | Tạo sản phẩm và các SKU/ảnh trong cùng lần lưu |
| `/admin/products/:id/edit` | Sửa thông tin, giá, trạng thái, SKU, màu, size, ảnh và thứ tự ảnh |

Ba phần của form:

1. **Thông tin sản phẩm:** mã, tên, danh mục, form regular/slim/oversize, chất liệu, mô tả, giá gốc, giá khuyến mãi, trạng thái.
2. **Biến thể:** thêm/sửa SKU; mã màu, tên màu và size; ngừng kinh doanh hoặc kinh doanh lại. Chỉ dòng SKU mới chưa lưu mới có nút bỏ; SKU đã lưu dùng trạng thái.
3. **Hình ảnh:** tải ảnh từ máy, chọn dùng chung hoặc theo màu, điền nguồn/quyền sử dụng, đưa lên/xuống và gỡ ảnh khỏi danh mục.

Giá đặt tại sản phẩm và dùng chung cho các SKU, đúng mô hình của B. Giá là số nguyên VND dương; giá khuyến mãi để trống hoặc không vượt giá gốc. Không nhập giá riêng từng SKU.

Mã sản phẩm và SKU không được trùng, kể cả bản đã ngừng kinh doanh. Cặp sản phẩm/màu/size là duy nhất. Cùng mã màu phải có cùng tên màu trong một sản phẩm. Size được kiểm tra theo danh mục: chữ XXS–XXL, eo 28–36 hoặc chiều cao 60–160. Không chuyển một SKU sang sản phẩm khác.

Sản phẩm mới mặc định ngừng kinh doanh để Admin chủ động kiểm tra trước khi mở bán. SKU mới không tự sinh số lượng tồn kho; trang tồn kho hiển thị 0 và hàng được nhập qua nghiệp vụ kho.

## Bảo toàn giao dịch

[Migration 19](../database/migrations/19_admin_products.sql) bổ sung:

- `products.version` và RPC lưu nguyên tử thông tin sản phẩm, các SKU và metadata ảnh. Form gửi phiên bản đã đọc; nếu người khác đã lưu trước, server từ chối với `VERSION_CONFLICT`. Bản nhập được giữ lại; **Tải bản mới** hỏi trước khi bỏ bản nhập.
- Thu hồi INSERT/UPDATE/DELETE/TRUNCATE trực tiếp trên ba bảng danh mục đối với anon/authenticated; dùng RPC có kiểm tra Admin. Trigger chặn xóa cứng sản phẩm/SKU/media, kể cả khi xóa bằng tài khoản database có quyền cao.
- `product_media.is_active`: gỡ ảnh chỉ lưu trạng thái ẩn. SKU bị bỏ khỏi payload vẫn được giữ nguyên, không tự xóa hoặc tự ngừng bán.
- Snapshot trên `order_items`: mã/tên sản phẩm, SKU, mã/tên màu, size và đường dẫn ảnh. Đơn mới lấy thông tin từ database khi chèn dòng hàng; không tin snapshot do người gọi gửi lên và không cho sửa snapshot đã lưu.
- Admin đọc đơn qua `get_admin_order` và ứng dụng đọc lịch sử đơn đều ưu tiên snapshot. Sửa tên/màu/SKU/giá hoặc ngừng bán không đổi thông tin, đơn giá và tổng tiền của đơn đã đặt. Tồn thực có/đang giữ và trạng thái đơn không bị thay đổi khi lưu danh mục.

Các đơn có trước migration 19 được điền snapshot từ danh mục **tại thời điểm nâng cấp**. Không thể khôi phục tên/ảnh cũ nếu chúng đã bị sửa trước khi có snapshot; `unit_price` và số tiền đơn vẫn giữ nguyên.

## Ảnh và Storage

Dùng bucket public `product-images` của B. Migration cập nhật giới hạn 5 MB và MIME JPEG/PNG/WebP nếu bucket đã tồn tại; không tự tạo bucket hoặc dữ liệu ảnh mẫu.

Ảnh mới dùng đường dẫn `products/{product_id}/{uuid}.jpg|png|webp`. Client kiểm tra dung lượng, MIME và chữ ký tệp; upload với `upsert:false`, mỗi ảnh thay thế dùng đường dẫn mới. RPC kiểm tra đối tượng Storage đã tồn tại và đúng sản phẩm trước khi gắn metadata. Ảnh mới cần nguồn và quyền sử dụng; metadata ảnh cũ thiếu hai trường này vẫn được giữ để tương thích dữ liệu của B.

Policy Storage chỉ cho Admin tải ảnh. Không cho ghi đè ảnh sản phẩm. Không cho xóa file còn được metadata ảnh/video hoặc snapshot đơn hàng tham chiếu, bao gồm ảnh đã gỡ khỏi danh mục. Bucket public tiếp tục phục vụ link ảnh cũ.

Ảnh tải thành công nhưng chưa lưu metadata có thể trở thành tệp mồ côi khi bỏ form. Không tự xóa sau lỗi lưu/mất mạng vì không thể biết chắc giao dịch đã commit hay chưa. Chỉ dọn các đối tượng đã xác nhận không được tham chiếu; policy cho phép Admin xóa tệp mồ côi. Không xóa trực tiếp dòng `storage.objects` trên hệ thống thật; dùng Storage API/Dashboard để dọn file.

Ảnh đầu tiên theo thứ tự Admin chọn là ảnh đại diện của danh sách sản phẩm, view danh mục và adapter ứng dụng. Gallery theo màu ưu tiên ảnh đúng màu, rồi ảnh dùng chung, rồi ảnh đại diện. Ảnh ngừng hiển thị bị lọc khỏi truy vấn mua sắm, kể cả khi Admin đang dùng cửa hàng.

## API

| RPC | Tham số chính | Quyền và kết quả |
|---|---|---|
| `get_admin_product_options()` | Không | Admin; danh mục với size_type và customer_group |
| `get_admin_products(...)` | p_search, p_active, p_limit, p_offset | Admin; total/items; cả sản phẩm ngừng kinh doanh |
| `get_admin_product(p_product_id)` | UUID sản phẩm | Admin; thông tin, version, SKU, ảnh đang hiển thị, cờ đã có giao dịch |
| `admin_save_product(...)` | p_product jsonb, p_variants jsonb, p_media jsonb, p_expected_version int | Admin; lưu một giao dịch; trả sản phẩm vừa lưu |
| `get_admin_order(p_order_id)` | UUID đơn | Giữ quyền chi nhánh từ migration 18; thêm ưu tiên snapshot |

Tạo mới gửi `p_expected_version=null`; sửa gửi version đã đọc. Mỗi SKU và ảnh có UUID riêng. Server không tự xóa SKU bị thiếu trong danh sách. Danh sách ảnh gửi lên là bộ ảnh đang muốn hiển thị; ảnh cũ bị bỏ khỏi danh sách sẽ được ẩn. Video hiện có được giữ nguyên.

Mã lỗi chính: `FORBIDDEN`, `PRODUCT_NOT_FOUND`, `VERSION_CONFLICT`, `DUPLICATE_CATALOG`, `INVALID_PRICE`, `INVALID_VARIANT`, `INVALID_MEDIA`, `INVALID_REQUEST`, `CATALOG_DELETE_FORBIDDEN`, `HISTORY_READ_ONLY`.

## Cài đặt và kiểm thử

1. Dựng database theo [thứ tự migration](../database/README.md) đến 18; sau đó chạy toàn bộ `19_admin_products.sql` trong Supabase SQL Editor bằng tài khoản quản trị. File có transaction và chạy lại được.
2. Xác nhận bucket `product-images` đã có, public. Tài khoản thử phải có `profiles.role='admin'`.
3. Cập nhật frontend cùng migration 19: frontend mới đọc `product_media.is_active`; chưa có cột này thì truy vấn danh mục ảnh sẽ lỗi. Nếu phải chạy lại migration cũ thay view/policy, áp dụng lại 19 → 20 → 21 → 22 → 23 → 24 → 25 theo thứ tự (tồn kho dùng migration 20, xử lý đơn dùng 21, phiếu nhập dùng 22, xuất/điều chỉnh dùng 23, bản in đơn dùng 24).
4. Chạy `cd frontend`, `npm run web -- --port 8086`, mở `http://localhost:8086/admin/products`. Host tĩnh cần xử lý đường dẫn động `/admin/products/:id/edit`.

```powershell
npm run test:admin:products
npm test
npm run lint -- --no-cache
npm run typecheck
.\node_modules\.bin\expo.cmd export --platform web --output-dir .expo/admin-export
```

Bộ 11 kiểm thử mới thực thi migration 01–19 trên PGlite/PostgreSQL nhúng và kiểm tra API/adapter: quyền Admin, chặn ghi trực tiếp, giá/size/mã trùng, lưu nguyên tử và hoàn tác, xung đột phiên bản, giữ SKU khi payload thiếu, snapshot/đơn giá/ảnh sau khi ngừng bán, bảo vệ Storage, tệp mồ côi, chạy lại migration và khôi phục trạng thái.

Tổng suite hiện tại: **250/250 đạt** (cục bộ; [Supabase thật còn lỗi quyền tồn kho](KIEM_TRA_TICH_HOP_VA_PHAN_QUYEN_2026-12-07.md)), bao gồm kiểm thử tồn kho theo chi nhánh và xử lý đơn hàng. Lint, TypeScript và export web đạt. Kiểm thử Edge trên bản production cục bộ dùng Supabase fixture đã xác minh các luồng tạo/sửa, giá/SKU/trạng thái, upload ảnh thật từ tệp cục bộ, gắn màu/sắp xếp/gỡ ảnh, tệp không hợp lệ, giữ bản nhập khi quay lại cửa sổ, xung đột, chặn nhân viên và giao diện 390 px. Không có JavaScript page errors. Bằng chứng cục bộ ở `frontend/.expo/admin-product-qa/` (không commit).

Migration chưa được áp dụng lên Supabase thật trong phiên triển khai mã nguồn này; kiểm thử SQL cục bộ và giao diện fixture không thay thế bước triển khai và thử tài khoản thật.

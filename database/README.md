# Database - Supabase SQL, migrations, seeds, RLS and ERD

## Kiểm tra tích hợp và gói nâng cấp quản trị

Ngày 07/12/2026, kiểm thử cục bộ đạt 250/250 nhưng **Supabase đang cấu hình vẫn cho anonymous đọc tồn thực tế/đang giữ**. Xem [báo cáo và bước xác minh lại](../docs/KIEM_TRA_TICH_HOP_VA_PHAN_QUYEN_2026-12-07.md); chưa nghiệm thu quyền trên backend thật.

Nếu database đã có đủ migration 01–16, chủ sở hữu database có thể xem và áp dụng [gói 17–25](deploy/17_25_admin_workspace.sql) thay cho chạy riêng từng file 17–25. Cập nhật frontend và Edge Function dùng `v_inventory_available` trước khi siết quyền bảng tồn. Gói có một transaction, hash nguồn, kiểm tra sơ bộ schema nền và kiểm tra quyền cuối; không thay thế việc đối chiếu schema thực tế. Nếu lỗi, thực hiện `ROLLBACK;` rồi xử lý nguyên nhân trước khi chạy lại. Policy tồn công khai tùy chỉnh làm gói dừng để quản trị viên xem xét.

Tạo lại/kiểm tra gói từ thư mục gốc:

```powershell
node database/scripts/build-admin-bundle.cjs
node database/scripts/build-admin-bundle.cjs --check
cd frontend
npm run test:admin:integration
npm run check:admin:live
```

Lệnh cuối chỉ đọc bằng public key, không dùng phiên đăng nhập hay service_role. Exit 1 báo truy cập trái quyền; exit 2 là chưa kết luận; exit 0 chưa xác nhận quyền Admin/manager. Kết quả trong `frontend/.expo/integration-qa/live-anonymous-probe.json` không lưu giá trị dòng tồn. Chưa triển khai gói lên Supabase thật trong phiên kiểm tra này.

## Dựng lại database (Supabase → SQL Editor, chạy đúng thứ tự)

| Bước | File | Nội dung |
|---|---|---|
| 1 | `migrations/01_schema.sql` | 14 bảng, ràng buộc, index, trigger `updated_at`, trigger tạo `profiles` khi đăng ký |
| 2 | `migrations/02_functions.sql` | View `v_product_catalog`, `v_inventory_available`; hàm `add_to_cart`, `place_order`, `update_order_status`, `restock`; job pg_cron hết hạn nhận hàng |
| 3 | `migrations/03_seed.sql` | 3 chi nhánh, 5 danh mục, 5 sản phẩm, 15 SKU, 45 dòng tồn kho, bảng size, ảnh, chính sách |
| 4 | `migrations/04_rls.sql` | Bật RLS 14 bảng, phân quyền khách / manager / admin, quyền upload Storage |
| 5 | `migrations/05_delivery_schema.sql` | Tuần 2 (B2): giao hàng, phí ship, voucher, thanh toán, chống gọi lặp, tọa độ chi nhánh; nhóm khách hàng, size trẻ em, bộ sưu tập, đánh giá, nguồn ảnh (chỉ cấu trúc) |
| 6 | `migrations/06_order_functions.sql` | Tuần 2 (B5, B6): `find_fulfilling_branches`, `place_order` mới (pickup + delivery), trạng thái giao hàng, job tự hủy đơn pending quá 24 giờ |

**Thứ tự đầy đủ = thứ tự tên file** (có hai file 05 và hai file 06):

`01_schema` → `02_functions` → `03_seed` → `04_rls` → `05_customer_groups` → `05_delivery_schema` → `06_home_sections` → `06_order_functions` → `07_buy_now` → `08_auth_profiles` → `09_fix_checkout_flow` → `10_notifications` → `11_support_chat` → `12_product_reviews` → `13_ai_assistant` → `14_resume_ai` → `15_assistant_cards` → `16_brand_cloud` → `17_apriori_publish` → `18_admin_workspace` → `19_admin_products` → `20_branch_inventory` → `21_order_processing` → `22_stock_receipts` → `23_stock_operations` → `24_order_print_documents` → `25_admin_support_inbox`

| File | Nội dung |
|---|---|
| `25_admin_support_inbox.sql` | Hộp thư web dùng lại chat: RPC phân trang/tin cũ, quyền chi nhánh/Hỏi chung, siết RLS và hàm cũ; khóa gửi lại không trùng. Không chuyển lịch sử riêng khi khách hỏi đơn khác chi nhánh. Xem `docs/HOP_THU_NHAN_VIEN_WEB.md`. |
| `24_order_print_documents.sql` | RPC chỉ đọc phiếu bán/biên nhận theo quyền đơn: giá lúc mua/snapshot, phí/giảm giá/tổng; chặn tiền không khớp và biên nhận chưa thanh toán. Không tích hợp hóa đơn điện tử. Xem `docs/PHIEU_BAN_HANG_VA_BIEN_NHAN.md`. |
| `23_stock_operations.sql` | Phiếu xuất/điều chỉnh có lý do, xác nhận tối đa một lần; khóa tồn, chặn giảm vượt lượng chưa giữ, lịch sử trước-sau; phiếu/dòng/hiệu ứng bất biến và RLS theo chi nhánh. Xem `docs/XUAT_KHO_VA_DIEU_CHINH_TON.md`. |
| `22_stock_receipts.sql` | Phiếu nhập nhiều SKU: draft chưa cộng tồn; xác nhận nguyên tử có khóa dòng, gửi lại không cộng lặp; snapshot SKU/người/thời điểm, quyền chi nhánh. Chặn restock cộng trực tiếp bằng RECEIPT_REQUIRED. Xem `docs/PHIEU_NHAP_KHO.md`. |
| `21_order_processing.sql` | Xử lý đơn theo cách nhận; tìm mã/tên/điện thoại, lịch sử bất biến theo quyền chi nhánh, chuyển trạng thái có khóa dòng/trạng thái dự kiến/UUID chống lặp. Giữ tồn kho/COD/thông báo của B và RPC khách hủy đơn. Xem `docs/QUAN_LY_VA_XU_LY_DON_HANG.md`. |
| `20_branch_inventory.sql` | Tồn kho theo chi nhánh: tổng hợp trước phân trang, lọc mức tồn/kinh doanh, có thể bán bằng 0 khi ngừng bán hoặc đóng chi nhánh. Giữ số thực có/đang giữ và quyền từ migration 18. Xem `docs/TON_KHO_CHI_NHANH.md`. |
| `19_admin_products.sql` | Quản lý danh mục chỉ Admin: lưu sản phẩm/SKU/ảnh nguyên tử có version; ảnh gỡ bằng trạng thái; snapshot đơn; chặn xóa cứng/ghi trực tiếp/ghi đè ảnh. Cập nhật frontend cùng migration vì có `product_media.is_active`. Xem `docs/QUAN_LY_SAN_PHAM.md`. |
| `18_admin_workspace.sql` | Khung quản trị: RPC context/dashboard/đơn/tồn kho theo chi nhánh; siết RLS đơn và kho; tách tồn khả dụng công khai. Cập nhật app/AI đọc `v_inventory_available` trước khi áp dụng. Xem `docs/WEB_QUAN_TRI.md`. |
| `17_apriori_publish.sql` | RPC thay luật Apriori nguyên tử, chỉ service_role được gọi; kiểm tra sản phẩm đang bán, chỉ số và vế trái/phải trước khi thay. App vẫn đọc association_rules cũ và dùng gợi ý dự phòng nếu chưa có luật. Xem `backend/apriori/README.md`. |
| `05_customer_groups.sql` | Nhóm khách (Nam / Nữ / Trẻ em / Em bé) cho danh mục |
| `06_home_sections.sql` | Bán chạy (`get_home_best_sellers`), bộ sưu tập trang chủ |
| `07_buy_now.sql` | (Cũ, bị file 09 thay thế) hàm mua ngay `place_buy_now_order` |
| `08_auth_profiles.sql` | Hồ sơ cho tài khoản Google, `ensure_my_profile` |
| `09_fix_checkout_flow.sql` | Sửa lỗi rà soát: xóa `place_buy_now_order` (luôn lỗi), thêm `place_cart_order` (đặt từ giỏ + xóa món đã đặt khỏi giỏ), chống tràn số khi giảm giá, bán chạy tính cả đơn `delivered`, người ngoài nhận `ORDER_NOT_FOUND`, chặn `restock` khi thiếu hồ sơ, không lộ bộ sưu tập đang ẩn |
| `16_brand_cloud.sql` | Đổi thương hiệu sang **Cloud**: thêm mã `CLOUD10` (giảm 10%), tắt `UNIQLO10` (giữ lại cho các đơn cũ đã dùng) |
| `15_assistant_cards.sql` | Trợ lý AI gửi kèm tối đa 3 thẻ sản phẩm (`support_messages.product_ids`) và 1 thẻ đơn hàng: hàm `post_assistant_reply` (chỉ service role; bỏ sản phẩm ngừng bán và đơn không thuộc khách). Hàm cũ `post_assistant_message` giữ nguyên |
| `14_resume_ai.sql` | Bật lại Trợ lý AI cho cuộc trò chuyện đã chuyển nhân viên: hàm `resume_ai_assistant` (khách bấm "Hỏi Trợ lý AI", nhân viên bấm "Trả cho AI") |
| `13_ai_assistant.sql` | Trợ lý AI trả lời trước trong chat: vai `assistant`, `handled_by` (`ai`/`staff`) — khi AI xử lý thì không báo nhân viên, nhân viên nhắn vào là tiếp quản; `handoff_to_staff`, `post_assistant_message` (chỉ service role); bảng `ai_usage`. Thay `send_support_message` của file 11 |
| `12_product_reviews.sql` | Khách tự đánh giá sản phẩm **đã nhận** (thay QD04): 1 đánh giá / khách / sản phẩm, sửa được; lưu màu · size đã mua, thẻ nhanh; hàm `submit_product_review`, `delete_my_review`, `get_my_reviewable_items`; admin ẩn qua `set_review_hidden`; view `product_rating_summary` (trung bình, phân bố sao) |
| `11_support_chat.sql` | Chat khách ↔ nhân viên: `support_conversations`, `support_messages` (chỉ đọc qua RLS), hàm `open_support_conversation`, `send_support_message`, `mark_support_read`, `close_support_conversation`; câu hỏi về đơn chuyển cho quản lý chi nhánh của đơn, câu hỏi chung mọi quản lý đều thấy, admin thấy tất cả; nhân viên trả lời → khách nhận thông báo; bật Realtime |
| `10_notifications.sql` | Thông báo trạng thái đơn: bảng `notifications` (khách chỉ đọc của mình), trigger trên `orders` tạo thông báo cho mọi lần đổi trạng thái (kể cả job tự hủy), hàm `mark_notifications_read`, bật Realtime, tạo thông báo cho đơn có sẵn |

**Đã chạy tới 24?** Chạy toàn bộ `25_admin_support_inbox.sql`, cập nhật frontend và mở menu Hộp thư. Dùng cùng support_conversations/support_messages/notifications, không có bảng chat thứ hai. Manager chỉ chi nhánh được phân công đang hoạt động và Hỏi chung theo B. Thử `npm run test:admin:support`; xem [hướng dẫn](../docs/HOP_THU_NHAN_VIEN_WEB.md). Nếu chạy lại 11/13/14, cần áp dụng lại các migration tiếp theo và 25 sau cùng để không khôi phục quyền cũ.

**Đã chạy tới 23?** Chạy toàn bộ `24_order_print_documents.sql` rồi cập nhật frontend. Trong chi tiết đơn, mở Phiếu bán / Biên nhận để xem trước, in hoặc lưu PDF A4; biên nhận chỉ dành cho đơn hoàn tất đã thanh toán. Thử `npm run test:admin:documents`; xem [hướng dẫn](../docs/PHIEU_BAN_HANG_VA_BIEN_NHAN.md).

**Đã chạy tới 22?** Chạy toàn bộ `23_stock_operations.sql` rồi cập nhật frontend để mở menu Xuất / điều chỉnh. Phiếu có lý do, lập chưa đổi tồn; xác nhận kiểm tra lượng chưa giữ và ghi lịch sử trước-sau, gửi lại không xử lý lặp. Thử `npm run test:admin:stock-operations`; xem [hướng dẫn](../docs/XUAT_KHO_VA_DIEU_CHINH_TON.md).

**Đã chạy tới 21?** Chạy toàn bộ `22_stock_receipts.sql` rồi cập nhật frontend để mở menu Nhập kho. RPC restock cũ giữ chữ ký nhưng không còn cộng hàng; client cũ cần chuyển sang lập và xác nhận phiếu. Không backfill các lần nhập cũ thiếu thông tin người/thời điểm. Thử `npm run test:admin:receipts`; xem [PHIEU_NHAP_KHO.md](../docs/PHIEU_NHAP_KHO.md).

**Đã chạy tới 20?** Chạy toàn bộ `21_order_processing.sql`, rồi cập nhật frontend để xử lý đơn và xem lịch sử. Đơn cũ được tạo một mốc trạng thái khi nâng cấp; không khôi phục lịch sử chưa từng lưu. Lời gọi danh sách cũ 5 tham số và `update_order_status` của khách vẫn tương thích. Thử `npm run test:admin:orders`; hướng dẫn tại [QUAN_LY_VA_XU_LY_DON_HANG.md](../docs/QUAN_LY_VA_XU_LY_DON_HANG.md). Nếu chạy lại migration cũ thay API/policy, áp dụng lại 18 → 19 → 20 → 21 → 22 → 23 → 24 → 25 theo thứ tự.

**Đã chạy tới 19?** Chạy `20_branch_inventory.sql`, rồi cập nhật frontend để dùng bộ lọc và tổng tồn kho mới. Các lời gọi cũ bốn tham số vẫn được hỗ trợ. Thử quyền, số liệu và phân trang bằng `npm run test:admin:inventory`.

**Đã chạy tới 18?** Chạy `19_admin_products.sql`, xác nhận bucket public `product-images` đã có, rồi cập nhật frontend để dùng menu Sản phẩm. Giá dùng chung cấp sản phẩm; không xóa sản phẩm/SKU/media. Đơn cũ được backfill snapshot bằng danh mục lúc nâng cấp; đơn giá/tổng tiền không thay đổi. Thử bằng `npm run test:admin:products`.

**Đã chạy tới 17?** Cập nhật frontend và Edge Function `shop-assistant` mới (đọc `v_inventory_available`), rồi chạy `18_admin_workspace.sql` để bật khung quản trị và chặn đọc đơn/kho trái chi nhánh. Chạy `npm run test:admin` để thử quyền bằng PostgreSQL nhúng; không dùng service_role key trong frontend.

**Đã chạy tới 16?** Chạy thêm `17_apriori_publish.sql` trước khi dùng lệnh publish của công cụ Apriori. Migration không tự sinh hay ghi dữ liệu demo.

**Đã chạy tới 15 trên Supabase rồi?** Chạy thêm `16_brand_cloud.sql` (mã giảm giá `CLOUD10`).

**Đã chạy tới 14?** Chạy thêm `15_assistant_cards.sql` rồi deploy lại Edge Function (`backend/deploy/shop-assistant.index.ts`).

**Đã chạy tới 13?** Chạy `14_resume_ai.sql` (nút bật lại Trợ lý AI) rồi `15_assistant_cards.sql`.

**Đã chạy tới 12?** Chạy `13_ai_assistant.sql`, `14_resume_ai.sql`, rồi deploy Edge Function theo `backend/README.md`.

**Lưu ý:** file 13 thay hàm của file 11 — nếu chạy lại file 11 thì phải chạy lại 12 và 13 sau đó.

**Đã chạy tới 11?** Chạy `12_product_reviews.sql` (đánh giá sản phẩm) rồi `13_ai_assistant.sql`.

**Đã chạy tới 10?** Chạy `11_support_chat.sql` (chat với cửa hàng) rồi `12_product_reviews.sql`. Từ migration 25 có thêm hộp thư web `/admin/inbox`. Nhân viên cũng trả lời bằng app: đăng nhập tài khoản `manager` / `admin` → Tôi → Hộp thư khách hàng.

**Đã chạy tới 09?** Chạy `10_notifications.sql` rồi `11_support_chat.sql`. Tab Thông báo của app đọc bảng `notifications`; chưa chạy file 10 thì tab báo lỗi tải, các màn khác vẫn chạy.

Sau file 10, kiểm tra Realtime: Database → Publications → `supabase_realtime` có bảng `notifications`. Nếu không có (project tắt Realtime), app vẫn tự tải lại thông báo mỗi 60 giây và khi mở tab.

Kiểm thử toàn bộ migration trên máy (không cần Supabase): `cd frontend && npm run test:checkout`.

Các file 05 → 16 chạy trong một transaction: lỗi ở đâu thì không có gì thay đổi, sửa xong chạy lại cả file. File 09 → 16 chạy lại nhiều lần vẫn an toàn (theo thứ tự).

**Đổi chữ ký `place_order` ở file 06:** bản cũ (`p_branch_id, p_items, …`) bị xóa. App gọi qua `frontend/src/api/orderApi.ts`: `placeCartOrder()` (đặt từ giỏ) và `placeOrder()` (mua ngay, không đụng giỏ). `p_idempotency_key` là **uuid**: app tạo một mã cho mỗi lần đặt và gửi lại đúng mã đó khi bấm lại.

Nếu file 02 báo lỗi `pg_cron`: Database → Extensions → bật **pg_cron**, chạy lại đoạn cuối file 02.

## Trước đó cần có

- Storage → 2 bucket **public**: `product-images` (ảnh, 5 MB), `product-video` (video, 50 MB).

## Tài khoản test

1. Authentication → Users → tạo `khach@test.com`, `quanly@test.com`, `admin@test.com`.
2. SQL Editor:

```sql
update public.profiles
set role = 'manager', branch_id = (select id from public.branches where code = 'CN01')
where id = (select id from auth.users where email = 'quanly@test.com');

update public.profiles set role = 'admin', branch_id = null
where id = (select id from auth.users where email = 'admin@test.com');
```

## Kiểm tra nhanh

```sql
select count(*) from public.product_variants;                          -- 15
select count(*) from public.inventory;                                 -- 45
select * from public.v_inventory_available where available_quantity = 0;  -- 3 dòng
select tablename, rowsecurity from pg_tables where schemaname = 'public'; -- 18 dòng true (sau file 05)

-- Sau file 05, 06
select code, latitude, longitude from public.branches;                 -- 3 dòng có tọa độ
select * from public.vouchers;                                          -- CLOUD10, FREESHIP (UNIQLO10 đã tắt từ file 16)
select jobname, schedule from cron.job;                                 -- 2 job
select branch_code, can_fulfill, missing_items
from public.find_fulfilling_branches(
  (select jsonb_agg(jsonb_build_object('variant_id', id, 'quantity', 1))
   from public.product_variants where sku = 'SM001-BLUE-L'));          -- CN01 false
```

## Quy ước

- Giá: số nguyên VND. Size áo XS–XXL, quần 28–36.
- Ảnh: `products/{mã SP}/{mã màu}/{số}.webp` trong bucket `product-images`.
- App KHÔNG ghi thẳng `orders`, `order_items`, `inventory` — chỉ qua hàm `rpc`.
- Sửa database về sau: thêm file mới (`07_...sql`), không sửa file đã chạy.
- Quy định nghiệp vụ tuần 2 (QD01–QD37), trạng thái đơn, tồn kho, mã lỗi: Google Sheet "Thiet_ke_du_lieu_App_quan_ao", các tab có hậu tố "(mới)".

## Tài liệu liên quan

- `docs/ERD_App_quan_ao.drawio` — mở bằng app.diagrams.net
- Google Sheet "Thiet_ke_du_lieu_App_quan_ao" — trường dữ liệu, ràng buộc, quy tắc tồn kho, trạng thái đơn
- Tài liệu API Supabase — Tuần 1 (cho frontend) + `frontend/src/api/`

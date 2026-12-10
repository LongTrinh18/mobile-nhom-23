# Phân rã chức năng và thiết kế web quản trị Cloud

Ngày lập: 06/12/2026. Trạng thái: thiết kế đề xuất để đối chiếu và chốt với B.

Web quản trị dùng chung dữ liệu Cloud Mobile, phục vụ admin toàn hệ thống và quản lý từng chi nhánh. Phần nghiệp vụ về đơn, giá, giữ hàng và tồn kho tiếp tục do Supabase kiểm soát. Bản thiết kế xác định màn hình, quyền, thao tác và thay đổi backend; chưa tạo ứng dụng web hoặc thay đổi database.

## 1. Cơ sở đối chiếu với tài liệu B

Ưu tiên đọc các migration theo thứ tự đầy đủ trong database/README.md. Một hàm có thể đã bị migration sau thay thế; không lấy riêng file 02 làm hợp đồng hiện hành.

| Nguồn | Nội dung dùng để đối chiếu |
|---|---|
| [Hướng dẫn database](../database/README.md), [ERD](../database/docs/ERD_App_quan_ao.drawio) | Thực thể, quan hệ, thứ tự migration, vai trò và quy tắc dựng dữ liệu |
| [01_schema](../database/migrations/01_schema.sql), [05_delivery_schema](../database/migrations/05_delivery_schema.sql), [05_customer_groups](../database/migrations/05_customer_groups.sql) | Sản phẩm/SKU, kho, khách hàng, voucher, COD và nhóm khách |
| [04_rls](../database/migrations/04_rls.sql) | Quyền đọc/ghi và set_user_role |
| [06_order_functions](../database/migrations/06_order_functions.sql), [09_fix_checkout_flow](../database/migrations/09_fix_checkout_flow.sql) | Hợp đồng trạng thái đơn và cập nhật kho; file 09 là bản thay thế quan trọng |
| [06_home_sections](../database/migrations/06_home_sections.sql), [11_support_chat](../database/migrations/11_support_chat.sql), [12_product_reviews](../database/migrations/12_product_reviews.sql) | Bộ sưu tập, phạm vi chat, kiểm duyệt đánh giá |
| [13_ai_assistant](../database/migrations/13_ai_assistant.sql), [14_resume_ai](../database/migrations/14_resume_ai.sql), [15_assistant_cards](../database/migrations/15_assistant_cards.sql) | AI/nhân viên tiếp quản, nhật ký AI, thẻ trong chat |
| [Hợp đồng A–B–C tuần 1](CONTRACT_B_C.md), [tài liệu Supabase](SUPABASE_TRONG_DU_AN.pdf) | Bối cảnh thiết kế ban đầu; không dùng để ghi đè quy tắc mới |
| [API hiện có](../frontend/src/api/), [công cụ Apriori](../backend/apriori/README.md), [migration 17](../database/migrations/17_apriori_publish.sql) | Khả năng tái sử dụng; Apriori/migration 17 hiện là phần phát triển cục bộ, cần B xác nhận khi triển khai |

Google Sheet “Thiet_ke_du_lieu_App_quan_ao”, các tab nghiệp vụ mới QD01–QD37, được database/README.md dẫn chiếu nhưng không có bản xuất hoặc URL trong repo. Những quyết định ở mục 12 cần B đối chiếu thêm với Sheet. Tài liệu này không xác nhận các migration đã chạy trên Supabase thật.

### Những khác biệt phải xử lý

| Tài liệu/cách hiểu ban đầu | Mã nguồn hiện tại | Hệ quả cho web |
|---|---|---|
| category, price_vnd, sku_id trong hợp đồng tuần 1 | products.category_id, base_price/sale_price; inventory.variant_id và reserved_quantity | Dùng schema mới và adapter; không tạo lại bảng theo hợp đồng cũ |
| Khách chưa được tự viết đánh giá | Migration 12 cho khách đã nhận hàng viết/sửa đánh giá | Web kiểm duyệt, không nhập thay nội dung đánh giá thật |
| Chỉ nhận tại cửa hàng | Có pickup và delivery, hai chuỗi trạng thái | Bộ lọc và nút thao tác phải phụ thuộc fulfillment_type |
| Có thể mô phỏng chuyển khoản/ví theo scope cũ | Database chỉ nhận payment_method = cod | MVP chỉ thể hiện COD |
| API admin có upload như phần mô tả tổng quát | adminApi.ts chỉ có restock và setUserRole; media.ts chỉ ghép URL | Phải viết lớp upload và lưu metadata |
| Manager chỉ thấy dữ liệu chi nhánh mình | Đơn có RLS theo chi nhánh; inventory hiện SELECT công khai | Không được coi bộ lọc giao diện là ranh giới bảo mật kho |
| Báo cáo cũ ghi AI/Apriori chưa có | Đã có Edge Function AI; Apriori được bổ sung cục bộ | Tách giao diện quan sát với chức năng chạy job bằng secret |

## 2. Phạm vi và phân rã chức năng

Phạm vi phiên bản đầu: vận hành đơn, sản phẩm/SKU/ảnh, nhập kho, người dùng/vai trò hiện có, dashboard cơ bản, hỗ trợ khách và kiểm duyệt. Không thêm thanh toán trực tuyến, API hãng vận chuyển, lợi nhuận kế toán hoặc quy trình đổi trả hoàn tiền.

```text
0. Web quản trị Cloud
   1. Truy cập và phiên làm việc
      Đăng nhập · kiểm tra vai trò/chi nhánh · đăng xuất
   2. Danh mục bán hàng
      Sản phẩm · SKU · ảnh/video · danh mục · bảng size
   3. Vận hành chi nhánh
      Đơn hàng · tồn kho · phiếu nhập · thông tin chi nhánh
   4. Khách hàng và hỗ trợ
      Hồ sơ/vai trò · hộp thư · đánh giá
   5. Nội dung bán hàng
      Voucher · bộ sưu tập · chính sách/FAQ
   6. Theo dõi hoạt động
      Dashboard · lịch sử thao tác · thống kê AI · luật mua kèm
```

Không có vai trò user “staff” riêng trong profiles. Giá trị sender_role = staff trong chat là loại người gửi, không phải quyền đăng nhập mới. Một manager hiện gắn với một branch_id; quản lý nhiều chi nhánh cần mô hình khác và không nằm trong MVP.

## 3. Ma trận quyền đề xuất

A = admin; M = manager. Phạm vi M lấy từ profiles.branch_id ở máy chủ. Customer/anon không được vào các trang quản trị; trang đăng nhập không có chức năng tự đăng ký nhân viên.

| Chức năng | A | M | Nền tảng hiện có / điều kiện |
|---|---|---|---|
| Dashboard vận hành | Toàn hệ thống hoặc lọc chi nhánh | Chi nhánh của mình | Cần RPC tổng hợp có kiểm tra quyền |
| Đơn và chi tiết | Mọi chi nhánh | Chi nhánh của mình | Có RLS orders/order_items |
| Chuyển trạng thái/hủy | Theo trạng thái hợp lệ | Đơn chi nhánh mình, trạng thái hợp lệ | Có update_order_status; không sửa thẳng orders |
| Kho nghiệp vụ: thực có/đang giữ/khả dụng | Toàn bộ | Chi nhánh mình | Cần chốt lại quyền đọc inventory, xem mục 8 |
| Nhập hàng | Mọi chi nhánh | Chi nhánh mình | Có restock; cần chống nhập trùng và lịch sử |
| Điều chỉnh giảm, kiểm kê, chuyển kho | Chưa bật trong MVP | Chưa bật | Chưa có quy trình/RPC tương ứng |
| Sản phẩm, SKU, media | Tạo/sửa/ngừng bán | Đọc danh mục đang bán | RLS chỉ cho admin sửa; cần API quản trị |
| Danh mục, bảng size, chính sách | Quản lý | Đọc để tư vấn | Có bảng/RLS, thiếu lớp thao tác web |
| Chi nhánh | Quản lý | Xem thông tin chi nhánh mình | M không đổi địa chỉ/tọa độ/giờ mở |
| Voucher và bộ sưu tập | Quản lý | Đọc thông tin đang công khai | Có bảng/RLS; cần form và kiểm tra dữ liệu |
| Danh sách hồ sơ khách/tài khoản | Xem, gán vai trò qua RPC | Không có danh sách khách toàn hệ thống | M dùng thông tin người nhận trong đơn được phép xem |
| Chat theo đơn | Tất cả | Theo chi nhánh của cuộc trò chuyện | Có can_staff_support |
| Chat hỏi chung, branch_id = null | Tất cả | Mọi manager đều được xem/trả lời | Quy tắc hiện có, không phải chỉ người được gán |
| Ẩn/hiện đánh giá thật | Có | Không | Có set_review_hidden |
| Sửa sao/nội dung đánh giá thật | Không mở trên web | Không | Cần B thu hẹp policy admin FOR ALL còn giữ từ file 05 |
| Nhật ký AI | Xem | Không | ai_usage hiện chỉ admin được SELECT |
| Luật Apriori | Xem trong trang quản trị | Không mở trang quản trị này | Bản thân association_rules hiện là dữ liệu đọc công khai |
| Chạy/publish Apriori | Chưa có nút chạy trong MVP | Không | Python/secret ở backend; không gọi service_role từ trình duyệt |
| Audit | Mọi hoạt động được phép xem | Hoạt động vận hành chi nhánh mình | Cần bảng và RLS mới |

Việc ẩn menu chỉ phục vụ giao diện. Mọi truy vấn, RPC và thao tác từ URL trực tiếp đều phải kiểm tra quyền ở database hoặc endpoint phía máy chủ. Không dùng role do trình duyệt tự gửi để quyết định quyền.

## 4. Danh sách trang và nội dung chính

P0: nền tảng phải có để vận hành. P1: bổ sung trong phiên bản web đầu sau khi hợp đồng P0 ổn định. P2: mở rộng sau.

| Mã | Trang / đường dẫn đề xuất | Quyền | Nội dung và hành động chính | Mức |
|---|---|---|---|---|
| W01 | /admin/login; /admin/forbidden | A, M | Email/mật khẩu, xác minh hồ sơ, chặn thiếu quyền/thiếu chi nhánh, đăng xuất | P0 |
| W02 | /admin/dashboard | A, M | Bộ lọc thời gian/chi nhánh; đơn cần xử lý, giá trị đơn hoàn tất, cảnh báo kho | P1 |
| W03 | /admin/orders | A, M theo phạm vi | Tìm mã đơn; lọc trạng thái, pickup/delivery, ngày tạo; phân trang; mở chi tiết | P0 |
| W04 | /admin/orders/:id | A, M theo phạm vi | Người nhận, SKU, tiền, COD, thời hạn nhận, lịch sử; nút trạng thái hợp lệ và lý do hủy/thất bại | P0 |
| W05 | /admin/inventory | A, M theo phạm vi | SKU × chi nhánh; thực có, đang giữ, khả dụng; lọc thiếu hàng; không sửa trực tiếp số | P0 |
| W06 | /admin/stock-receipts; /new; /:id | A, M theo phạm vi | Nhập một SKU/lần trong MVP; xem trước tồn sau nhập, lý do, mã yêu cầu và lịch sử | P0 |
| W07 | /admin/products | A | Tìm theo mã/tên; lọc danh mục, nhóm khách, đang/ngừng bán; tạo và mở sửa | P0 |
| W08 | /admin/products/new; /:id/edit | A | Tab thông tin, SKU, media, bảng size riêng; lưu và ngừng bán; không xóa lịch sử | P0 |
| W09 | /admin/categories; /admin/size-charts | A | slug, code_prefix, gender/customer_group, size_type, thứ tự; bảng size chung | P1 |
| W10 | /admin/branches; /:id | A | Mã, địa chỉ, giờ mở, điện thoại, tọa độ, hoạt động; kiểm tra điều kiện trước đóng | P1 |
| W11 | /admin/promotions/vouchers; /collections | A | Voucher percent/free_shipping; bật/tắt; chọn và sắp xếp sản phẩm trong bộ sưu tập | P1 |
| W12 | /admin/users; /:id | A | Hồ sơ, vai trò, chi nhánh; đổi vai trò có xác nhận; chưa có tạo/khóa Auth user | P0 |
| W13 | /admin/support; /:id | A, M theo phạm vi | Hộp thư/khung chat, chưa đọc, AI/nhân viên, trả lời, đóng, trả cho AI | P1 |
| W14 | /admin/reviews | A | Lọc sản phẩm/sao/đang ẩn; xem nội dung và mua hàng liên quan; ẩn/hiện kèm lý do | P1 |
| W15 | /admin/policies | A | Chủ đề, tiêu đề, nội dung chính sách/FAQ dùng cho tư vấn | P1 |
| W16 | /admin/audit | A, M theo phạm vi | Ai làm gì, lúc nào, đối tượng, chi nhánh, thay đổi trước/sau; không sửa nhật ký | P0 |
| W17 | /admin/ai; /admin/recommendations | A | Nhật ký AI và các luật/đợt chạy Apriori; phần chạy job, cấu hình mở rộng ở P2 | P2 |

### Bố cục

Dùng sidebar theo nhóm chức năng, thanh trên hiển thị người dùng và chi nhánh. Admin chọn “Tất cả” hoặc một chi nhánh; manager luôn thấy chi nhánh được gán, không có lựa chọn “Tất cả”. Bộ lọc nằm trong URL để quay lại danh sách không mất trạng thái.

Danh sách có phân trang, trạng thái tải/rỗng/lỗi và nút thử lại. Các thao tác lưu/chuyển trạng thái khóa nút trong lúc gửi nhưng vẫn cần kiểm soát trùng ở backend. Thông báo thành công chỉ xuất hiện sau khi nhận kết quả commit.

```text
Chi tiết đơn
┌ Mã đơn · Trạng thái · Cách nhận · Chi nhánh ──────────────┐
│ Danh sách SKU, màu/size, số lượng │ Người nhận, liên hệ   │
│ Tiền hàng, giảm giá, phí, tổng   │ Địa chỉ / hạn nhận    │
│ Lịch sử xử lý                   │ COD / trạng thái tiền│
├ Nút hành động hợp lệ → xác nhận, lý do nếu cần ───────────┤
│ Thông báo kết quả hoặc dữ liệu mới nếu có xung đột        │
└──────────────────────────────────────────────────────────┘
```

## 5. Luồng thao tác

### 5.1 Đăng nhập

1. Đăng nhập Supabase Auth, tải hồ sơ bằng user ID của phiên.
2. Chỉ cho A/M tiếp tục. M phải có branch_id hợp lệ; sai cấu hình chuyển sang trang không đủ quyền.
3. Tải menu và dữ liệu theo quyền. Sau khi đổi vai trò/chi nhánh, làm mới hồ sơ và dữ liệu; không giữ kết quả từ phạm vi cũ.
4. Phiên hết hạn thì trở lại đăng nhập, chỉ giữ đích quay lại nội bộ hợp lệ.

Đổi vai trò phải có hiệu lực trên kiểm tra quyền máy chủ, kể cả khi tab cũ còn mở.

### 5.2 Xử lý đơn

1. Mở đơn từ danh sách thuộc phạm vi; người ngoài nhận ORDER_NOT_FOUND theo migration 09.
2. Đọc trạng thái mới nhất, hiển thị đúng hành động theo fulfillment_type.
3. Xác nhận thao tác; yêu cầu lý do với hủy/giao thất bại theo thiết kế web.
4. Gọi RPC đổi trạng thái, không gửi lại giá hay các dòng hàng để tính lại đơn.
5. Máy chủ khóa đơn, kiểm tra quyền/trạng thái, cập nhật kho và tạo thông báo theo các trigger đang có.
6. Tải kết quả và lịch sử mới. Nếu trạng thái đã thay đổi, báo xung đột và cho đọc lại; không tự thực hiện một hành động khác.

Hiện SQL cho phép bỏ trống lý do. Muốn coi lý do là bắt buộc thì B phải bổ sung kiểm tra máy chủ, không chỉ kiểm tra form.

### 5.3 Nhập kho

1. Chọn chi nhánh được phép, chọn SKU, nhập số nguyên dương và ghi chú.
2. Hiển thị thực có/đang giữ/khả dụng và dự kiến thực có sau nhập.
3. Tạo một request_id cho lần xác nhận; dùng lại cùng ID nếu thử lại sau lỗi mạng.
4. RPC mới kiểm tra quyền, chống trùng, cộng tồn và ghi phiếu/biến động trong cùng giao dịch.
5. Hiển thị mã phiếu và số liệu do máy chủ trả. Không tạo request_id mới chỉ vì chưa biết kết quả lần gửi trước.

restock hiện tại cộng hàng nhưng không nhận request_id và không ghi phiếu. Chặn nút bấm hai lần chưa đủ để tránh nhập trùng sau timeout.

### 5.4 Tạo/sửa sản phẩm

1. Admin nhập thông tin sản phẩm; thêm SKU theo màu/size.
2. Kiểm tra mã/slug/SKU trùng, giá và phạm vi size theo danh mục.
3. Upload media vào đúng bucket, nhận bucket/path; database không lưu URL công khai thay cho path.
4. RPC lưu sản phẩm, SKU và metadata ảnh trong một giao dịch; kiểm tra phiên bản để tránh ghi đè bản sửa của người khác.
5. Nếu lưu DB thất bại, giữ bản nhập và xử lý file mồ côi có kiểm soát; không xóa ảnh cũ trước khi tham chiếu mới được lưu.
6. SKU mới chưa có dòng inventory phải được hiển thị tồn 0 và nhập qua luồng kho.

Ngừng bán không hủy các đơn đã đặt. Không xóa cứng sản phẩm/SKU đang được order_items tham chiếu. categories hiện chưa có is_active: MVP không tự đưa thêm nút “ẩn danh mục”.

### 5.5 Đổi vai trò

1. Admin mở hồ sơ tài khoản hiện có; chọn customer/manager/admin.
2. Chọn chi nhánh bắt buộc khi cấp manager; server xóa branch_id với các vai trò còn lại như hợp đồng hiện có.
3. Hiển thị quyền sẽ thay đổi và yêu cầu xác nhận.
4. Máy chủ kiểm tra tài khoản/chi nhánh, bảo vệ admin cuối cùng và ghi audit trong cùng giao dịch.
5. Tải lại hồ sơ; nếu tác động phiên đang dùng thì cập nhật quyền/điều hướng ngay.

set_user_role hiện có chưa bảo vệ admin cuối cùng. MVP đề xuất chặn tự hạ quyền admin; việc này cần được thực thi ở RPC.

### 5.6 Chat và đánh giá

Chat: mở cuộc hợp lệ → tải tin/phân trang lịch sử → đánh dấu đã đọc → trả lời bằng send_support_message → nhận cập nhật Realtime. Nhân viên trả lời sẽ tiếp quản theo migration 13; dùng resume_ai_assistant để trả cho AI, close_support_conversation để đóng.

assigned_staff_id đã có nhưng chưa có hợp đồng nhận việc độc quyền. MVP không hứa chỉ người “được gán” mới trả lời. Muốn có nút nhận/chuyển người xử lý phải bổ sung RPC claim/reassign và quy tắc xử lý đồng thời.

Đánh giá: admin xem → chọn ẩn/hiện → nhập lý do → gọi set_review_hidden đã mở rộng để ghi lịch sử. Không có nút sửa sao hoặc lời nhận xét của khách trong web quản trị.

## 6. Trạng thái đơn và tác động tới kho

Đây là luồng hiện có trong migration 09; các chỗ “cần chốt” bên dưới chưa phải thay đổi đã triển khai.

```mermaid
flowchart LR
  P[pending] --> C[confirmed]
  C --> R[ready_for_pickup]
  R --> D[completed]
  P --> X[cancelled]
  C --> X
  R --> X
  P --> E[expired bởi job]
  R --> E
```

Sơ đồ trên dành cho pickup. Đơn pending quá 24 giờ, với cả pickup và delivery, và đơn pickup quá hạn nhận được job xử lý; không cho người dùng tự chọn expired.

Delivery: pending → confirmed → shipping → delivered hoặc delivery_failed. Chỉ pending/confirmed được hủy. Hiện chưa có chuyển delivery_failed về shipping hay hủy sau khi đã shipping.

| Sự kiện | Tác động hiện có |
|---|---|
| Tạo đơn | Tăng reserved_quantity |
| Hủy/hết hạn trước xuất hàng | Giảm reserved_quantity |
| Pickup completed | Giảm quantity và reserved_quantity; payment_status thành paid |
| Delivery shipping | Giảm quantity và reserved_quantity |
| Delivery delivered | payment_status thành paid; không trừ kho lần nữa |
| Delivery delivery_failed | Cộng lại quantity ngay |

Khả dụng = quantity − reserved_quantity, luôn giữ 0 ≤ reserved_quantity ≤ quantity. Web không cho sửa reserved_quantity.

Cần B xác nhận việc cộng lại kho ngay khi delivery_failed: giao thất bại và hàng đã thực sự quay về kho có thể là hai sự kiện khác nhau. Nếu cần tách, phải bổ sung trạng thái/quy trình hoàn hàng trước khi thêm nút tương ứng.

## 7. Hợp đồng API dùng lại và cần bổ sung

Các tên mới dưới đây là đề xuất, chưa tồn tại trong backend. Data API dùng /rest/v1/<bảng> và /rest/v1/rpc/<hàm>. Không cần dựng lại toàn bộ REST backend cho chức năng đã được Supabase cung cấp.

| Nghiệp vụ | Đã có trong repo | Cần bổ sung cho web |
|---|---|---|
| Đăng nhập/hồ sơ | signIn, signOut, getMyProfile | Adapter phiên web và guard A/M; không dùng nguyên callback deep link mobile |
| Danh sách/chi tiết đơn | getOrders, getOrderDetail; RLS orders/order_items | getAdminOrders: tìm mã, khoảng ngày, chi nhánh, fulfillment, phân trang, tổng số |
| Đổi trạng thái | updateOrderStatus → update_order_status | RPC transition_order có expected_status và request_id; ghi history/audit; giữ tương thích client mobile |
| Kho | inventory, v_inventory_available | RPC get_admin_inventory; chốt riêng dữ liệu công khai và số liệu vận hành |
| Nhập hàng | restock; adminApi.restock | RPC restock_with_receipt nhận request_id và note; trả receipt_id cùng số lượng sau commit |
| Sản phẩm/SKU | Bảng và policy admin quản lý | API quản trị đọc cả ngừng bán từ products, vì v_product_catalog lọc đang bán; RPC admin_save_product lưu nhiều bảng và kiểm tra version |
| Media | Storage policies, product_media, mediaUrl | Hàm upload/xóa/lưu metadata; kiểm tra bucket/type/kích thước và dọn file không còn dùng |
| Danh mục/chi nhánh/size/FAQ | Bảng và policy tương ứng | Wrapper CRUD, validate, báo lỗi ràng buộc; nhánh đóng cần kiểm tra nghiệp vụ |
| Voucher/bộ sưu tập | Bảng/RLS, cover_image_path, collection_products | Form; lưu membership/thứ tự bộ sưu tập nguyên tử; không suy diễn voucher có quota/ngày hiệu lực |
| Người dùng/vai trò | profiles, set_user_role; setUserRole | Phân trang/tìm hồ sơ; mở rộng RPC bảo vệ admin cuối cùng và audit |
| Tạo/mời/khóa tài khoản Auth | Chưa có endpoint quản trị trong repo | P2: endpoint máy chủ dùng Auth Admin; không đưa secret vào web |
| Chat | list/get/send/markRead/close/resume, Realtime | Phân trang inbox/tin nhắn; lọc branch/handled_by; claim/reassign ở P2 |
| Đánh giá | setReviewHidden, product_reviews | List cho admin gồm cả ẩn, lý do/lịch sử moderation, thu hẹp quyền sửa nội dung thật |
| Dashboard | get_home_best_sellers dành cho trang mua sắm | RPC get_admin_dashboard tổng hợp theo phạm vi, không dùng doanh số toàn hệ thống cho manager |
| Audit/lịch sử | Chưa có bảng nghiệp vụ chuyên dụng | API đọc có phân trang và giới hạn chi nhánh |
| AI/Apriori | ai_usage; association_rules; script và RPC 17 cục bộ | P2: API quan sát; nút chạy cần worker/job được kiểm tra admin, secret chỉ ở máy chủ |

### Hợp đồng tối thiểu cho các RPC mới

- get_admin_dashboard(p_from, p_to, p_branch_id): trả số đơn tạo mới theo created_at, số/giá trị đơn hoàn tất theo completed_at, số SKU thiếu hàng. Manager bị ràng buộc chi nhánh ở máy chủ.
- get_admin_inventory(p_branch_id, p_search, p_limit, p_cursor): trả SKU, chi nhánh, quantity, reserved_quantity, available_quantity; SKU chưa nhập có số 0.
- transition_order(p_order_id, p_expected_status, p_new_status, p_request_id, p_reason): trả trạng thái thực tế và sự kiện xử lý. Sai expected_status trả xung đột; request lặp cùng nội dung trả kết quả cũ.
- restock_with_receipt(p_branch_id, p_variant_id, p_quantity, p_request_id, p_note): số lượng nguyên dương; request_id gắn với người thao tác và payload, tái dùng với payload khác phải bị từ chối.
- admin_save_product(p_payload, p_expected_version, p_request_id): kiểm tra admin và ràng buộc; lưu product/variants/media refs; trả ID và version mới.
- Các API list thống nhất giới hạn trang, thứ tự ổn định, cursor hoặc offset theo hợp đồng B chốt; không chỉ tải 100/200 dòng đầu và coi là toàn bộ dữ liệu.

Mã lỗi hiện có như FORBIDDEN, ORDER_NOT_FOUND, INVALID_TRANSITION, INVALID_QUANTITY tiếp tục được ánh xạ. Mã xung đột phiên bản và request trùng khác payload là phần phải bổ sung/thống nhất với B.

## 8. Database và RLS cần bổ sung

### 8.1 Các thay đổi ưu tiên

| Đề xuất | Dữ liệu/ràng buộc chính | Vai trò |
|---|---|---|
| order_status_history | order_id, from_status, to_status, actor_id, actor_role, reason, request_id, created_at, source | Theo quyền xem đơn; job có source=system và actor null |
| stock_receipts + stock_receipt_items | Người nhập, branch_id, request_id unique, ghi chú; SKU và lượng nhập dương | A toàn bộ, M chi nhánh; một dòng/phiếu trong MVP |
| stock_movements | branch_id, variant_id, loại, delta/giá trị trước-sau của quantity và reserved; order/receipt tham chiếu | Chỉ RPC/trigger ghi; A toàn bộ, M chi nhánh |
| admin_audit_logs | Người thao tác, hành động, đối tượng, chi nhánh, thay đổi trước/sau, request_id, thời gian | Chỉ đọc theo quyền; không cho browser tự nhận actor_id |
| Version cho cấu hình có thể sửa | products và cấu hình cần kiểm soát đồng thời; version tăng cả khi sửa dữ liệu con qua RPC | Ngăn ghi đè âm thầm |
| Snapshot order_items | Mã/tên sản phẩm, SKU, màu, size tại lúc đặt; giữ unit_price hiện có | Giữ khả năng đọc đơn khi danh mục ngừng bán/đổi tên |

Đơn hiện nối tới product_variants/products; manager không được đọc danh mục đã ẩn. Vì vậy tên/màu/size của đơn cũ có thể thiếu khi đối tượng ngừng bán. B chọn snapshot và/hoặc API đọc chi tiết đơn có quyền hẹp. Backfill từ dữ liệu hiện tại chỉ là dữ liệu khôi phục, không đảm bảo đúng tên lịch sử.

Ghi lịch sử trong cùng transaction với thao tác, bao phủ cả place_order, cập nhật trạng thái, restock và job tự động. Không chỉ ghi log từ web, vì mobile và job vẫn làm thay đổi cùng database. Trigger nếu được dùng phải giữ được nguồn nghiệp vụ và actor đúng; không ghi hai lần cùng sự kiện.

### 8.2 Hai điểm RLS phải chốt riêng

**Tồn kho:** policy hiện tại cho mọi người SELECT inventory; v_inventory_available là security_invoker. Nếu yêu cầu M chỉ đọc thực có/đang giữ của chi nhánh mình, phải thay policy bảng và cung cấp RPC công khai chỉ trả khả dụng của SKU/chi nhánh đang hoạt động. Chỉ đổi sang view hiện có rồi thu hồi SELECT bảng sẽ không tự giải quyết được do security_invoker.

Frontend mobile hiện còn đọc inventory trong catalog-service.ts, còn các view danh mục có tổng hợp từ inventory. B phải chuyển đồng bộ adapter/view/RPC và kiểm thử danh mục, chọn SKU, giỏ, checkout trước khi siết quyền. Không thay RLS riêng cho web rồi làm danh mục mobile mất dữ liệu.

**Đánh giá:** migration 12 giữ policy admin FOR ALL từ file 05 để hỗ trợ đánh giá mẫu. Nếu quy tắc chốt là admin chỉ kiểm duyệt đánh giá thật, cần xem lại GRANT/policy và chỉ cho ẩn/hiện qua RPC. Quyền quản lý dữ liệu mẫu phải tách khỏi quyền sửa đánh giá do khách viết.

### 8.3 Các thay đổi phụ thuộc yêu cầu mở rộng

Chưa cần thêm cho MVP: đa chi nhánh cho một manager, bảng nhà cung cấp/chuyển kho, quota voucher, giá vốn, hoàn tiền, cấu hình AI qua web, hàng đợi chạy Apriori.

Nếu thêm thời hạn/quota/điều kiện voucher, B phải cập nhật place_order và cơ chế ghi nhận lượt dùng trong transaction; chỉ thêm trường vào form sẽ không thực thi được điều kiện.

Nếu thêm khóa tài khoản, cần thiết kế cả Auth Admin và trạng thái hoạt động trong kiểm tra quyền/RPC; không chỉ ẩn tài khoản ở danh sách.

Migration quản trị mới cần đặt sau migration đã được nhóm chốt. Không sửa ngược các migration 01–16. Migration 17 đang có ở bản làm việc phải được B xem xét trước khi đánh số phần tiếp theo.

## 9. Quy tắc dữ liệu cho form và dashboard

- Tiền là số nguyên VND; base_price > 0; sale_price để trống hoặc 0 < sale_price ≤ base_price. Giá nằm ở product, không tách giá từng SKU trong MVP.
- SKU unique và cặp product_id/color_code/size unique. size_type hiện có letter/waist/height; nhóm khách có men/women/kids/baby/unisex.
- Bảng size riêng sản phẩm ghi đè bảng danh mục; form phải thể hiện rõ phạm vi này.
- Voucher hiện chỉ có percent/free_shipping và applies_to all/delivery. Dùng bật/tắt với mã đã được đơn tham chiếu thay vì xóa cứng.
- Chi nhánh phải có giờ mở < giờ đóng; tọa độ hợp lệ. Đề xuất chặn đóng khi còn đơn chưa kết thúc hoặc manager chưa được điều chuyển, chờ B chốt.
- Dashboard ghi rõ “Giá trị đơn đã hoàn tất”: merchandise = subtotal_amount − discount_amount; tổng đơn = total_amount, có shipping_fee. Không trộn đơn pending/cancelled vào giá trị hoàn tất.
- payment_status chuyển paid theo trạng thái đơn trong SQL; không gọi đây là số tiền đã đối soát ngân hàng. Chưa có giá vốn nên không hiển thị lợi nhuận.
- Lọc ngày dùng khoảng thời gian có múi giờ UTC+7, chuyển thành [from, to) nhất quán. Lọc số đơn theo ngày tạo và giá trị hoàn tất theo completed_at.
- Tổng hợp ở máy chủ; không cộng doanh số từ một trang đơn đã phân trang trên trình duyệt.

## 10. Kiến trúc tích hợp

```mermaid
flowchart TD
  W[Web quản trị: giao diện và adapter API] --> A[Supabase Auth]
  W --> R[Data API và RPC với JWT người dùng]
  R --> D[PostgreSQL: RLS, khóa, transaction, lịch sử]
  W --> S[Storage với quyền admin]
  D --> N[Thông báo và Realtime cho mobile/web]
  W -. Chức năng nâng cao P2 .-> B[Endpoint máy chủ kiểm tra admin]
  B --> U[Auth Admin hoặc worker Apriori]
```

Chỉ publishable key và phiên người dùng nằm trong trình duyệt. Các thao tác đọc/ghi thường dùng JWT và RLS. Secret/service_role chỉ dùng trong endpoint hoặc worker cho tác vụ thực sự cần quyền đặc biệt; endpoint vẫn phải xác minh người gọi và quyền từ dữ liệu máy chủ.

Tái sử dụng kiểu dữ liệu và hợp đồng RPC hiện có; tách adapter quản trị để thêm phân trang và bộ lọc. Web không copy toàn bộ màn hình Expo hoặc tự tính lại nghiệp vụ giữ kho. Không truy vấn trực tiếp auth.users từ trình duyệt; email quản trị tài khoản không có trong profiles.

## 11. Tiêu chí nghiệm thu thiết kế và triển khai

| Tình huống | Kết quả phải đạt |
|---|---|
| Customer truy cập URL quản trị hoặc gọi RPC mới | Bị từ chối; không có dữ liệu quản trị |
| M đổi branch_id trên URL/request | Không đọc/sửa được dữ liệu vận hành riêng của chi nhánh khác; kiểm tra cả policy kho đã chốt |
| M mở đơn chi nhánh khác | Không có dữ liệu, ORDER_NOT_FOUND với thao tác trạng thái |
| Hai người cùng xử lý một đơn | Chỉ chuyển trạng thái hợp lệ; hành động dựa trạng thái cũ nhận xung đột |
| Thử lại phiếu nhập sau timeout | Một phiếu, một lần tăng kho; khác payload cùng request_id bị từ chối |
| Hủy/hết hạn/giao thất bại | Kho thay đổi đúng quy tắc B chốt, có lịch sử và thông báo |
| Sửa SKU đã ngừng bán, mở đơn cũ | Không mất thông tin cần xử lý đơn hoặc lịch sử giá |
| Upload được nhưng lưu DB lỗi | Không báo thành công giả; giữ bản nhập, có cách xử lý file không được tham chiếu |
| Hạ quyền admin cuối cùng | Máy chủ từ chối dù gọi API trực tiếp |
| M cần thông tin khách | Chỉ nhận thông tin người nhận thuộc đơn/cuộc trò chuyện được phép, không danh sách profiles toàn bộ |
| Ẩn đánh giá | Ẩn ở mobile với người khác, chủ đánh giá vẫn đọc theo RLS; không làm đổi điểm/nội dung thật |
| Tải nhiều trang dữ liệu | Không bỏ sót hoặc báo tổng doanh số từ chỉ trang đầu |
| Mobile thao tác sau migration quản trị | Giỏ, đặt hàng, kho, thông báo và chat hiện có vẫn hoạt động |

Kiểm thử cần có tầng database/RLS với A, M của hai chi nhánh, customer và anon; sau đó kiểm thử trình duyệt và hồi quy mobile. Kết quả kiểm thử của bản app trước đây không tự xác nhận các RPC quản trị mới.

## 12. Nội dung cần B chốt

| Mã | Quyết định | Ảnh hưởng nếu chưa chốt |
|---|---|---|
| B01 | Bộ nguồn nghiệp vụ mới nhất và trạng thái migration trên Supabase | Chưa khóa được hợp đồng triển khai thực tế |
| B02 | M có được đọc thực có/đang giữ của chi nhánh khác không; phạm vi dữ liệu công khai | Quyết định có phải chuyển adapter mobile và siết RLS inventory |
| B03 | delivery_failed có đồng nghĩa đã nhận hàng hoàn về kho không | Quyết định giữ luồng hiện tại hay bổ sung hoàn kho riêng |
| B04 | Bắt buộc lý do hủy/thất bại, lịch sử và expected_status | Quyết định hợp đồng RPC chuyển trạng thái |
| B05 | Giữ restock cũ và thêm RPC có phiếu/request_id; nhật ký cho cả mobile/job | Ngăn nhập trùng, bảo đảm đủ nguồn biến động |
| B06 | Snapshot đơn cũ; quyền đọc sản phẩm/SKU ngừng bán theo đơn | Bảo đảm quản lý vẫn xử lý được đơn lịch sử |
| B07 | Cấm tự hạ quyền, bảo vệ admin cuối cùng, điều kiện đóng chi nhánh | Tránh mất quyền quản trị hoặc bỏ lại đơn đang xử lý |
| B08 | Giới hạn admin đối với đánh giá thật và dữ liệu mẫu | Cần thay policy/GRANT phù hợp |
| B09 | MVP chỉ quản lý tài khoản có sẵn; tạo/mời/khóa ở giai đoạn sau | Xác định có cần endpoint Auth Admin ngay không |
| B10 | Có cần phân công chat độc quyền và chạy AI/Apriori từ web ngay không | Quyết định bổ sung claim RPC/job hay giữ thao tác hiện có |

## 13. Trình tự thực hiện sau khi chốt

1. B xác nhận các quyết định P0, cập nhật hợp đồng API và ERD, thống nhất thứ tự migration mới.
2. Làm đăng nhập/phân quyền, đơn và nhập kho cùng các kiểm thử RLS; không đợi hoàn tất toàn bộ trang nội dung.
3. Làm sản phẩm/SKU/media và quyền tài khoản; tích hợp lịch sử/audit và xử lý xung đột.
4. Bổ sung dashboard, nội dung bán hàng, chat và đánh giá theo phạm vi đã chốt.
5. Kiểm thử xuyên suốt cả web và mobile trên dữ liệu thử riêng; sau đó mới triển khai.
6. AI/Apriori qua web, kiểm kê/chuyển kho và chức năng tài khoản nâng cao chỉ đưa vào đợt sau nếu được chọn.

Tài liệu này là cơ sở bàn giao thiết kế cho người làm web và B. Các tên RPC/bảng mới là đề xuất; chưa phát sinh migration quản trị hoặc thay đổi quyền trên hệ thống thật.

# Phiếu bán hàng và biên nhận có thể in

Cập nhật ngày 06/12/2026. Từ chi tiết đơn, chọn **Phiếu bán / Biên nhận** để mở `/admin/orders/:id/print`. Dùng [migration 24](../database/migrations/24_order_print_documents.sql), quyền đơn từ migration 18/21 và snapshot danh mục từ migration 19.

## Cách sử dụng

1. Mở đơn trong phạm vi được phép, chọn **Phiếu bán / Biên nhận**.
2. Chọn **Phiếu bán hàng** hoặc **Biên nhận thanh toán** và đối chiếu bản xem trước.
3. Bấm **In / Lưu PDF**. Hệ thống tải lại dữ liệu và kiểm tra quyền/trạng thái/số tiền trước khi mở hộp thoại in.
4. Chọn máy in hoặc **Lưu dưới dạng PDF**, khổ A4. Có thể tắt đầu/chân trang của trình duyệt để bỏ URL và tiêu đề trình duyệt.

PDF được tạo bằng chức năng in của trình duyệt; chưa có tải PDF trực tiếp một lần bấm hoặc dịch vụ PDF bên ngoài. Bản xem trước và bản in dùng cùng HTML/CSS. Tính năng in dành cho web quản trị; native hiển thị hướng dẫn mở trình duyệt.

## Hai loại chứng từ

| Chứng từ | Điều kiện | Ý nghĩa |
|---|---|---|
| Phiếu bán hàng, mã `PBH-<mã đơn>` | Đơn có đủ dòng hàng và số tiền đối chiếu đúng | Thông tin đơn theo trạng thái hiện tại, gồm cả đơn chưa thanh toán/hủy/hết hạn |
| Biên nhận thanh toán, mã `BN-<mã đơn>` | `payment_status=paid` và trạng thái `completed` hoặc `delivered` | Thể hiện khoản tiền đã được hệ thống ghi nhận thanh toán |

Phiếu bán hàng hiển thị **Tổng tiền đơn**, không suy diễn rằng khách còn phải trả cho một đơn đã hủy. Trạng thái đơn và thanh toán được in rõ. Chọn biên nhận cho đơn chưa hoàn tất/chưa trả tiền bị backend từ chối; không thể biến COD chưa thu thành biên nhận đã thu tiền bằng cách đổi lựa chọn ở frontend.

In/xem/in lại đều chỉ đọc: không chuyển trạng thái, thu tiền, cập nhật tồn, tạo thông báo hay thêm lịch sử xử lý đơn. Mã chứng từ là tham chiếu theo đơn, không phải số hóa đơn do cơ quan thuế cấp. Chưa tích hợp hóa đơn điện tử, ký số, mã số thuế, tách VAT hoặc dịch vụ phát hành; mẫu ghi rõ **“Chứng từ nội bộ · Không phải hóa đơn điện tử.”**

## Nguồn dữ liệu và số tiền

Bản in có mã đơn/chứng từ, ngày đặt và thời điểm lấy dữ liệu (UTC+7), trạng thái, chi nhánh/địa chỉ/điện thoại, người nhận, SKU/tên/màu/size, số lượng, đơn giá lúc mua, thành tiền, giảm giá/mã ưu đãi, phí giao và tổng tiền VND.

- Đơn giá lấy `order_items.unit_price`; tên/SKU/màu/size dùng snapshot qua `get_admin_order`. Không đọc giá đang bán để tính lại đơn.
- Thành tiền dòng = số lượng × đơn giá đã lưu.
- Tiền hàng phải bằng tổng các dòng; tổng tiền phải bằng tiền hàng − giảm giá + phí giao hàng.
- Chiết khấu/mã ưu đãi và phí lấy từ chính đơn; không tự tính theo cấu hình/voucher hiện tại.
- Pickup in cửa hàng nhận và hạn nhận nếu có; delivery in địa chỉ giao và chi nhánh xử lý.
- Phương thức thanh toán lấy từ đơn. Backend B hiện chỉ hỗ trợ `cod`, nên in **Thanh toán khi nhận hàng (COD)**; không tự gán tiền mặt/chuyển khoản hoặc thêm phương thức chưa hỗ trợ.

RPC và frontend đều đối chiếu số tiền. Thiếu dòng hàng, số tiền sai/không khớp, kiểu thanh toán không hỗ trợ hoặc thiếu dữ liệu bắt buộc sẽ chặn bản in để kiểm tra đơn, không tự sửa dữ liệu hoặc in số mặc định bằng 0.

Đơn có trước migration 19 đã backfill nhãn danh mục tại thời điểm nâng cấp; không thể khôi phục tên/ảnh đã thay trước snapshot. Đơn giá và tiền đơn vẫn là dữ liệu đã lưu. Thông tin liên hệ chi nhánh là thông tin chi nhánh hiện tại; không suy diễn địa chỉ cửa hàng trong quá khứ.

## Quyền và an toàn

Admin in đơn toàn hệ thống; manager chỉ in đơn của chi nhánh đang được phân công và đang hoạt động. RPC lấy `auth.uid()`/profile và gọi lại kiểm tra phạm vi của `get_admin_order`. Nhân viên sở hữu đơn mua ở chi nhánh khác vẫn không dùng quyền chủ đơn để in qua quản trị. Khách/anon/thiếu profile không gọi được RPC này.

Trước mỗi lần mở hộp thoại in, frontend gọi RPC lại; đổi chi nhánh, thu hồi quyền, đổi trạng thái/thanh toán hoặc dữ liệu sai sẽ chặn in và loại bản xem trước cũ. Chuyển tài khoản/phạm vi/loại chứng từ bỏ phản hồi cũ. File đã lưu hoặc bản giấy đã in không thể thu hồi bằng việc đổi quyền sau đó.

Mẫu chỉ nhận dữ liệu cần in, không chứa user_id, ghi chú nội bộ, lịch sử người xử lý hoặc token. Các chuỗi khách hàng/danh mục/mã ưu đãi được escape HTML. Khung có sandbox/CSP, không chạy script, tải ảnh/font ngoài hoặc gửi dữ liệu sang dịch vụ khác. Không lưu HTML/PDF chứa dữ liệu khách vào database hay Storage khi xem/in.

## API và bố cục

`get_order_print_document(p_order_id uuid, p_document_type text default 'sale') → JSON`.

Loại là `sale` hoặc `receipt`. Kết quả gồm document_type/code, generated_at, currency, thông tin đơn/nhận/thanh toán, các số tiền và items có `unit_price`, `quantity`, `line_total`. Chỉ authenticated được EXECUTE và vẫn phải vượt kiểm tra role/chi nhánh. Không có bảng mới hay RPC ghi.

Lỗi chính: `ORDER_NOT_FOUND` ngoài phạm vi, `RECEIPT_NOT_PAYABLE` chưa đủ điều kiện biên nhận, `ORDER_DOCUMENT_INCONSISTENT` tiền/dòng không khớp, `INVALID_ORDER_DOCUMENT` loại sai.

Mẫu A4 dọc, lề 12 mm, bảng lặp tiêu đề ở trang sau; tránh tách dòng hàng và khối tổng tiền qua trang. Màu/size/SKU dài xuống dòng, tiền căn phải. Font hệ thống hỗ trợ tiếng Việt; không phụ thuộc font CDN. Trình duyệt quyết định máy in, tên file, thiết lập màu và đầu/chân trang.

## Triển khai và kiểm thử

1. Áp dụng các migration còn thiếu đúng [thứ tự](../database/README.md) đến 23 rồi chạy toàn bộ `24_order_print_documents.sql` bằng tài khoản quản trị database.
2. Cập nhật frontend. Nếu backend thiếu RPC, giao diện báo chưa cấu hình.
3. Host tĩnh cần ánh xạ `/admin/orders/<UUID>/print` tới route HTML động tương ứng; phiên đăng nhập vẫn bắt buộc. Không công khai HTML chứng từ theo URL không cần đăng nhập.

```powershell
cd frontend
npm run test:admin:documents
npm test
npm run lint -- --no-cache
npm run typecheck
.\node_modules\.bin\expo.cmd export --platform web --output-dir .expo/admin-export
```

12 kiểm thử mới dùng PostgreSQL nhúng PGlite với migration 01–24 và frontend adapter: giá/snapshot sau sửa/ngừng bán; hai cách nhận; voucher/phí/tổng; chỉ biên nhận đã thanh toán; quyền chi nhánh trước khi trả thông tin; dữ liệu không khớp; in lại/chạy lại migration không đổi đơn/kho/thanh toán/lịch sử; đổi quyền; HTML injection; bố cục nhiều trang; API và điều hướng đăng nhập an toàn.

Tổng suite **250/250 đạt** (cục bộ; [Supabase thật còn lỗi quyền tồn kho](KIEM_TRA_TICH_HOP_VA_PHAN_QUYEN_2026-12-07.md)); lint, TypeScript và export web đạt. Edge headless với fixture Supabase đã kiểm tra bản xem trước, lời gọi print sau lần lấy dữ liệu mới, chặn biên nhận chưa thu tiền, lỗi tiền sai, HTML escape, màn 390 px, từ chối đơn ngoài chi nhánh và đổi phân công/thu hồi quyền ngay trước in.

Kiểm tra PDF dùng đúng HTML từ lời gọi in, xuất bằng Chromium và đọc lại bằng pypdf: phiếu bán pickup 1 trang, biên nhận delivery 1 trang, biên nhận thử 65 dòng 5 trang. Đã đối chiếu tên tiếng Việt, giá, phí, giảm giá, tổng, cách nhận/thanh toán, dòng cuối và tiêu đề bảng lặp ở từng trang. Không có JavaScript page errors. PDF/ảnh/result ở `frontend/.expo/admin-document-qa/`, dữ liệu mô phỏng, không commit.

Trong bài thử headless, window.print được ghi nhận thay cho hộp thoại hệ điều hành; PDF dùng engine Chromium thật. Chưa thử máy in vật lý hoặc áp dụng migration/kiểm tra tài khoản trên Supabase thật.

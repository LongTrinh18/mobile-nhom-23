# Hướng dẫn kiểm tra Cloud sau khi cập nhật mã nguồn

Kho đang ở commit `05ad1f4` (merge PR #11: Cloud). Các commit GitHub gần nhất đổi thương hiệu/logo/bảng màu Cloud và sửa thẻ sản phẩm có nút lồng nhau. Phần quản trị, kho, chứng từ và kiểm thử mở rộng đang có trong workspace sau các yêu cầu phát triển; còn thay đổi chưa commit/push, không phải toàn bộ đều đã nằm trên GitHub.

## Bắt đầu kiểm tra

Mở ứng dụng **Cloud** trên Pixel_10a. Bản hiện tại dùng development build SDK 58, mã nguồn từ Metro cổng 8084. Nếu thấy ứng dụng UNIQLO cũ hoặc Expo Go SDK 57, đó không phải bản cần thử. Đăng nhập bằng tài khoản thử do nhóm cấp; không tự suy luận mật khẩu từ email trong README.

Máy ảo được khởi động nguội, bỏ snapshot cũ; khung đặt tỷ lệ 30% và nằm trong vùng làm việc Windows. Lần chạy này chọn GPU host, tắt Vulkan sau khi chế độ software làm Android không phản hồi.

**Kết quả mở máy thực tế:** đã build/cài `com.cloudshop.mobile`; development menu xác nhận `exposdk:58.0.0`. Trang chủ, Tôi và màn đăng nhập email/Google mở được. Trang chủ hiện báo `product_media: column product_media.is_active does not exist`: Supabase chưa có đủ schema mà frontend mới yêu cầu, nên chưa thể thử đầy đủ danh mục/checkout. Không đổi sang dữ liệu giả để che lỗi này. Máy đang để ở màn Đăng nhập cho người dùng tự nhập tài khoản.

## Thử trên điện thoại

| Luồng | Thao tác | Nội dung kiểm tra |
|---|---|---|
| Trang chủ Cloud | Chuyển Nam / Nữ / Trẻ em / Em bé; chọn danh mục | Thương hiệu, giao diện, nội dung theo nhóm và sản phẩm |
| Tìm và lọc | Mở danh sách, nhập tên/mã, chọn nhóm và mức giá | Danh sách đúng bộ lọc; quay lại không mất lựa chọn |
| Chi tiết | Chọn màu, size, số lượng; xem ảnh/bảng size/tồn cửa hàng | Ảnh theo màu, SKU, giá và khả năng nhận hàng |
| Giỏ hàng | Thêm hai món, chỉ đánh dấu một món rồi tới thanh toán | Chỉ thanh toán món chọn; giữ món chưa chọn |
| Mua ngay | Chọn SKU rồi Mua ngay | Đi thẳng tới checkout; không lấy nhầm giỏ hàng |
| Nhận tại cửa hàng | Chọn chi nhánh, kiểm tra thông tin và mã CLOUD10 | Giá/giảm giá/tổng, khả năng đáp ứng, thời hạn giữ hàng |
| Giao hàng | Chọn Giao hàng, điền địa chỉ/vị trí | Chi nhánh đáp ứng, phí giao và tổng tiền |
| Đơn hàng | Mở tab Đơn hàng, lọc trạng thái, xem chi tiết | Phân biệt cách nhận; giá lúc mua; hủy khi trạng thái cho phép |
| Thông báo | Mở tab Thông báo | Trạng thái mới, số chưa đọc và đánh dấu đọc |
| Tài khoản | Tôi → đăng nhập/đăng ký hoặc thông tin cá nhân | Email/mật khẩu, Google, cập nhật hồ sơ/đổi mật khẩu phù hợp loại tài khoản |
| Tư vấn và chat | Mở mục hỗ trợ/chat | AI tư vấn; chuyển nhân viên; xem tin cũ; quay lại AI |
| Gợi ý và đánh giá | Xem mua kèm ở chi tiết/giỏ; đánh giá sau nhận hàng | Gợi ý có hàng, không lặp món; chỉ đánh giá sản phẩm đủ điều kiện |

Dùng tài khoản và dữ liệu thử khi đặt/hủy đơn hoặc gửi tin: ứng dụng đang trỏ vào Supabase thật. Google OAuth cần cấu hình provider/redirect hợp lệ trên Supabase; có development build không đồng nghĩa đã xác minh tài khoản Google thật.

## Thử web quản trị trên máy tính

Truy cập **http://localhost:8084/admin/login** khi Metro đang chạy. Web quản trị là giao diện riêng trong cùng dự án; trên điện thoại dùng app khách hàng và hộp thư nhân viên ở Tôi khi có quyền.

| Chức năng | Cách thử và kết quả thiết kế |
|---|---|
| Đăng nhập/phân quyền | Admin xem toàn hệ thống; manager chỉ chi nhánh được phân công đang hoạt động. Sửa URL/tham số chi nhánh không cấp thêm quyền |
| Sản phẩm, SKU, ảnh | Admin tạo/sửa giá, màu, size, sắp ảnh và ngừng kinh doanh; không xóa lịch sử giao dịch |
| Tồn kho | Xem tồn thực tế, đang giữ, có thể bán; lọc/tìm/chi nhánh; số tổng theo cùng phạm vi quyền |
| Đơn hàng | Tìm đơn, xem chi tiết/cách nhận, chuyển trạng thái hợp lệ, xem người/thời điểm/lý do |
| Nhập kho | Lập phiếu nhiều SKU chưa cộng tồn; xác nhận mới cộng; gửi lại không cộng lần hai |
| Xuất/điều chỉnh | Có phiếu và lý do; không dùng hàng đã giữ; xem tồn trước/sau; phiếu xác nhận không sửa/xóa |
| Phiếu bán/biên nhận | Từ chi tiết đơn mở xem trước, in hoặc Lưu PDF; dùng giá lúc mua, phí và tổng; biên nhận chỉ đơn đủ điều kiện thanh toán |
| Hộp thư | Dùng chat hiện có; hội thoại theo đơn đúng chi nhánh; nhóm Hỏi chung dùng chung cho manager hợp lệ |

**Backend thật chưa nghiệm thu:** kiểm tra ngày 07/12/2026 phát hiện anonymous còn đọc được tồn nội bộ; các RPC quản trị trả PGRST202 khi kiểm tra anonymous. Khi chạy Android còn xác nhận thiếu cột `product_media.is_active` (được bổ sung ở migration 19). Cần B/người quản trị đối chiếu và triển khai migration, frontend/Edge tương ứng rồi thử bằng tài khoản thật. Chi tiết và [gói SQL đã kiểm thử](KIEM_TRA_TICH_HOP_VA_PHAN_QUYEN_2026-12-07.md). Lỗi RPC khi mở quản trị có thể thuộc tình trạng triển khai này; không coi là tính năng đã chạy đầy đủ trên backend thật.

## Mở lại những lần sau

Giữ Metro chạy trong lúc thử. Với bản Cloud development build đã cài:

```powershell
cd C:\Users\JuLong\uniqlo-mobile\frontend
& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" -e reverse tcp:8084 tcp:8084
npm.cmd run start:dev -- --localhost --port 8084
```

Sau khi Metro sẵn sàng, mở Cloud hoặc nhấn `a` trong terminal. Nếu thay SDK/native dependency, làm theo [hướng dẫn SDK 58](SDK58_UPGRADE.md). Expo mô tả việc đồng bộ native từ cấu hình ở [Continuous Native Generation](https://docs.expo.dev/workflow/continuous-native-generation/).

Web quản trị: [trang và quyền](WEB_QUAN_TRI.md). Kết quả kiểm tra trước lần mở app: **250/250 kiểm thử cục bộ**, **8/8 bộ giao diện web**; kết quả này không thay thế kiểm tra Supabase thật.

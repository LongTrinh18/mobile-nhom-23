# QUẢN LÝ DỮ LIỆU ĐÁNH GIÁ, BÌNH LUẬN VÀ ẢNH ĐÁNH GIÁ (PRODUCT REVIEWS & RATINGS)

Tài liệu này hướng dẫn cấu trúc dữ liệu đánh giá, quy tắc phân biệt **Dữ liệu tham khảo/mô phỏng** và **Phản hồi khách hàng thật**, cùng bộ dữ liệu mẫu chuẩn hóa cho ứng dụng **UNIQLO Mobile / Cloud Mobile**.

---

## I. PHÂN BIỆT DỮ LIỆU MÔ PHỎNG VÀ PHẢN HỒI THẬT

| Tiêu chí | Dữ liệu Tham khảo / Mô phỏng (Sample Benchmark) | Phản hồi Khách hàng Thật (Real Customer Feedback) |
| :--- | :--- | :--- |
| **Giá trị `user_id`** | `user_id IS NULL` | `user_id` có giá trị UUID của tài khoản Auth (`auth.uid()`) |
| **Ràng buộc Mua hàng** | Nhập sẵn từ seed script để hỗ trợ khách vãng lai tham khảo | Bắt buộc đã mua và nhận hàng thành công (`completed` / `delivered`) |
| **Nguồn khởi tạo** | Do Admin / Seed Migration thiết lập (`03_seed.sql`, `27_product_reviews_seed.sql`) | Khách hàng thực hiện qua RPC `submit_product_review` |
| **Liên kết Đơn hàng** | `order_id = NULL` | `order_id` liên kết trực tiếp tới đơn hàng đã giao |
| **Khả năng chỉnh sửa** | Cố định trên hệ thống | Khách hàng có thể sửa hoặc xóa đánh giá của chính mình |

---

## II. QUY TẮC CẤU TRÚC ĐÁNH GIÁ CHUẨN

1. **Số sao (`rating`):** Giá trị số nguyên từ **1 đến 5 sao**.
2. **Nội dung nhận xét (`content`):** Chuỗi ký tự độ dài tối đa 1000 ký tự.
3. **Thẻ nhanh (`tags`):** Mảng ký tự (tối đa 5 thẻ), ví dụ: `ARRAY['Mặc vừa vặn', 'Vải mềm mịn', 'Giao hàng nhanh', 'Đúng mô tả']`.
4. **Nhãn biến thể đã mua (`variant_label`):** Chuỗi dạng `{Màu_sắc} · {Kích_thước}` (Ví dụ: `Đen · M`, `Trắng lụa · S`, `Vàng tươi · 110`).
5. **Đính kèm Ảnh (`product_media`):** Hình ảnh đánh giá thực tế được liên kết thông qua `product_id` và `color_code` trong bảng `product_media`.

---

## III. BẢNG DỮ LIỆU ĐÁNH GIÁ MẪU CHO CÁC SẢN PHẨM

| Mã SP | Tên người đánh giá | Số sao | Thẻ nhanh (Tags) | Nhãn biến thể | Nội dung nhận xét |
| :--- | :--- | :---: | :--- | :--- | :--- |
| **AT001** | Nguyễn Minh Anh | ⭐⭐⭐⭐⭐ 5/5 | `Mặc vừa vặn`, `Vải mềm mịn` | `Đen · M` | Áo thun mặc rất thoải mái, vải cotton thấm hút mồ hôi tốt. Giặt không bị xù lông hay phai màu. |
| **SM001** | Trần Hoàng Long | ⭐⭐⭐⭐⭐ 5/5 | `Đúng mô tả`, `Sang trọng` | `Xanh nhạt · L` | Áo sơ mi dệt Oxford form slim phom rất chuẩn, mặc đi làm trông rất lịch sự. |
| **AK001** | Lê Quốc Bảo | ⭐⭐⭐⭐ 4/5 | `Mỏng nhẹ`, `Chống nắng tốt` | `Xanh navy · L` | Áo khoác mỏng nhẹ, gấp gọn mang đi làm hàng ngày rất tiện. Cản gió và chống nắng ổn. |
| **WSH001**| Phạm Thùy Linh | ⭐⭐⭐⭐⭐ 5/5 | `Vải lụa mịn`, `Đẹp như ảnh` | `Trắng lụa · S` | Sơ mi lụa Chiffon mặc rất mát và rủ form. Màu trắng lụa ở ngoài đẹp hơn trong ảnh. |
| **WDR001**| Đỗ Mai Phương | ⭐⭐⭐⭐⭐ 5/5 | `Tôn dáng`, `Giao nhanh` | `Đen huyền · M` | Đầm dáng xòe A tôn dáng cực kỳ. Chất vải co giãn nhẹ mặc rất dễ chịu. |
| **KTS001**| Chị Hoàng Yến | ⭐⭐⭐⭐⭐ 5/5 | `An toàn cho bé`, `Màu đẹp` | `Vàng tươi · 120` | Bé nhà mình rất thích hình in cartoon. Vải cotton mềm không gây ngứa da bé. |
| **BBD001**| Mẹ Bé Tôm | ⭐⭐⭐⭐⭐ 5/5 | `Mềm mại`, `Nút bấm tiện` | `Hồng phấn · 70` | Bodysuit cài đũng rất tiện khi thay tã cho bé. Chất vải cotton thoáng mát mồ hôi. |

---

## IV. SCRIPT SEED DỮ LIỆU ĐÁNH GIÁ TỰ ĐỘNG

Script SQL sẵn sàng chạy tại file `database/migrations/27_product_reviews_seed.sql`.

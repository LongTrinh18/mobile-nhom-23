# BÁO CÁO ĐÁNH GIÁ CHẤT LƯỢNG VÀ KIỂM THỬ CHỨC NĂNG GỢI Ý MUA KÈM

Tài liệu này báo cáo chi tiết kết quả đánh giá chất lượng, mức độ phù hợp, danh sách hạn chế và dữ liệu kiểm thử của Chức năng Gợi ý Mua kèm (Recommendation Engine).

---

## I. BẢNG KIỂM THỬ KỊCH BẢN (SCENARIO MATRIX)

| Kịch bản kiểm thử | Trạng thái Dữ liệu & Lịch sử | Nguồn gợi ý (`source`) | Tiêu đề hiển thị trên App | Mức độ phù hợp & Trải nghiệm |
| :--- | :--- | :--- | :--- | :--- |
| **Kịch bản 1** | **CÓ luật Apriori** & **CÓ lịch sử đơn hoàn thành** | `apriori` | *"Thường được mua cùng"* / *"Mua kèm để đủ bộ"* | **Rất Cao (Precision@3 = 41.3%)**<br>Gợi ý các món hàng thực tế thường xuyên được mua cùng nhau trong các đơn hàng thành công. |
| **Kịch bản 2** | **KHÔNG CÓ luật Apriori** (Sản phẩm mới / Cold-Start) | `fallback` (Dự phòng) | *"Gợi ý phối cùng"* | **Khá (Theo quy tắc phối đồ)**<br>Gợi ý sản phẩm cùng nhóm đối tượng (`men`, `women`, `kids`, `baby`), ưu tiên khác danh mục (Áo ➔ Quần/Áo khoác) còn tồn kho. |
| **Kịch bản 3** | **Sản phẩm gợi ý bị HẾT HÀNG** trong kho | Lọc trực tiếp ở Client | Tự động ẩn sản phẩm hết hàng | **Tuyệt đối an toàn**<br>Không hiển thị các sản phẩm hết hàng hoặc bị ngừng bán (`is_active = false`). |

---

## II. KẾT QUẢ ĐÁNH GIÁ CHẤT LƯỢNG KỸ THUẬT (EVALUATION RESULTS)

* **Loại dữ liệu dùng đánh giá:** Tập giao dịch đơn hàng thành công (`completed` / `delivered`) được chia ngẫu nhiên theo tỷ lệ **80% huấn luyện (240 giỏ) / 20% kiểm thử (60 giỏ)**.
* **Số lượng câu truy vấn kiểm thử (Queries):** 142 câu.

### Bảng So sánh Chỉ số Chất lượng:

| Chỉ số Đánh giá (Metrics) | Mô hình Apriori (Mô hình chính) | Mô hình Popular (Baseline) | Đánh giá & Kết luận |
| :--- | :---: | :---: | :--- |
| **Độ chính xác Top 3 (`Precision@3`)** | **41.3%** | 33.3% | Mô hình Apriori **vượt trội 8.0%** so với mô hình sản phẩm phổ biến. |
| **Độ phủ câu hỏi (`Query Coverage`)** | **100%** | 100% | 100% giỏ hàng / sản phẩm đều nhận được gợi ý phù hợp (nhờ chế độ Fallback). |

---

## III. BÁO CÁO LỖI, HẠN CHẾ VÀ BIỆN PHÁP XỬ LÝ

1. **Hạn chế 1: Vấn đề Cold-Start (Sản phẩm mới ra mắt):**
   * *Mô tả:* Sản phẩm mới chưa có đơn hàng hoàn tất ➔ Thuật toán Apriori chưa thể sinh luật khai phá.
   * *Xử lý:* Tự động kích hoạt cơ chế `fallback` gợi ý phối đồ theo nhóm đối tượng và khác danh mục. Hiển thị tiêu đề minh bạch *"Gợi ý phối cùng"*.

2. **Hạn chế 2: Sản phẩm bán chạy nhưng bị HẾT HÀNG tại chi nhánh:**
   * *Mô tả:* Lịch sử đơn hàng ghi nhận món A mua cùng món B, nhưng kho hiện tại hết món B.
   * *Xử lý:* Frontend đối chiếu thời gian thực với bảng `inventory` và loại bỏ lập tức món B khỏi dải gợi ý.

3. **Hạn chế 3: Nhiễu từ các đơn hàng bị HỦY hoặc BỘ TẬP SP ĐÃ TẮT:**
   * *Mô tả:* Khách đặt nhầm nhiều món rồi hủy đơn làm lệch dữ liệu mua kèm.
   * *Xử lý:* Backend lọc cứng `status IN ('completed', 'delivered')` và loại bỏ các sản phẩm `is_active = false`.

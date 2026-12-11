# CHUẨN BỊ DỮ LIỆU GIAO DỊCH CHO THUẬT TOÁN GỢI Ý MUA KÈM (APRIORI & CO-PURCHASE)

Tài liệu này quy định quy tắc thu thập dữ liệu đơn hàng cho thuật toán Khai phá Luật Kết hợp Apriori (Co-purchase / Cross-selling) và nguyên tắc **tách biệt dữ liệu mô phỏng không ảnh hưởng đến kho hàng thực tế**.

---

## I. QUY TẮC LỌC DỮ LIỆU ĐƠN HÀNG THỰC TẾ (REAL TRANSACTIONS)

Để thuật toán khai phá luật mua kèm đạt độ chính xác cao và phản ánh đúng hành vi tiêu dùng, dữ liệu đầu vào **CHỈ LẤY TỪ CÁC ĐƠN HÀNG ĐÃ HOÀN THÀNH**:

### 1. Điều kiện Đơn hàng Hợp lệ (Included Orders):
* **Trạng thái nhận tại shop:** `status = 'completed'` (Khách đã nhận hàng thành công tại cửa hàng).
* **Trạng thái giao tận nơi:** `status = 'delivered'` (Shipper đã giao hàng thành công cho khách).
* **Ràng buộc:** Chỉ lấy các đơn hàng chứa từ 2 sản phẩm trở lên để tính toán tập mục thường xuyên (Frequent Itemsets).

### 2. Loại bỏ Hoàn toàn các Đơn chưa/không Hoàn thành (Excluded Orders):
* ❌ **Đơn bị hủy:** `status = 'cancelled'` (Khách hoặc shop hủy đơn).
* ❌ **Đơn hết hạn nhận:** `status = 'expired'` (Khách không đến nhận tại shop quá 3 ngày).
* ❌ **Đơn đang xử lý:** `status = 'pending'`, `'confirmed'`, `'ready_for_pickup'`, `'shipping'`, `'delivery_failed'`.

---

## II. NGUYÊN TẮC TÁCH BIỆT DỮ LIỆU MÔ PHỎNG (SYNTHETIC MOCK DATA)

1. **Không ảnh hưởng Tồn kho (`inventory`):**
   * Dữ liệu mô phỏng giao dịch mẫu (ví dụ `demo.csv` hoặc `demo_transactions.py` trong `backend/apriori/`) được xử lý hoàn toàn ngoài luồng database chính.
   * Tuyệt đối **KHÔNG tạo các dòng đơn hàng giả vào bảng `orders`** hoặc **KHÔNG trừ tồn kho thực tế trong bảng `inventory`**.
2. **Quy trình Đẩy Luật Gợi ý (Publishing Rules):**
   * Sau khi chạy thuật toán Apriori offline, các luật kết hợp thu được (Support, Confidence, Lift) sẽ được cập nhật nguyên tử vào bảng `association_rules` thông qua hàm RPC:
     ```sql
     select public.replace_association_rules(p_rules jsonb);
     ```
   * Hàm RPC tự động loại bỏ các sản phẩm đã ngừng bán (`is_active = false`) trước khi áp dụng.

---

## III. BẢNG MẪU LUẬT KẾT HỢP GỢI Ý MUA KÈM (`association_rules`)

| Sản phẩm đang chọn (Antecedents) | Gợi ý Mua kèm (Consequents) | Độ hỗ trợ (Support) | Độ tin cậy (Confidence) | Chỉ số Lift | Giải thích hành vi mua kèm |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **`AT001`** (Áo thun cotton) | **`QJ001`** (Quần jean slim) | 25.0% | 68.5% | **2.35** | Khách mua Áo thun nam thường mua kèm Quần jean để tạo outfit dạo phố năng động. |
| **`SM001`** (Áo sơ mi Oxford) | **`QK001`** (Quần kaki đứng) | 18.2% | 72.0% | **2.80** | Khách mua Áo sơ mi công sở có xu hướng mua cùng Quần kaki để đi làm. |
| **`WSH001`** (Sơ mi lụa nữ) | **`WPT001`** (Quần Tây ống rộng) | 15.4% | 65.0% | **2.45** | Bộ đôi trang phục công sở nữ thanh lịch bán kèm phổ biến. |
| **`KTS001`** (Áo thun Kid) | **`KPT001`** (Quần thun Kid) | 20.0% | 80.0% | **3.10** | Phụ huynh mua áo thun cho bé thường chọn mua nguyên bộ kèm quần thun. |

---

## IV. CÂU LỆNH KIỂM THỬ THUẬT TOÁN APRIORI

Để chạy kiểm thử thuật toán và quy tắc lọc đơn hàng hoàn thành mà không ảnh hưởng tới database:

```bash
cd frontend
npm run test:recommendations
```

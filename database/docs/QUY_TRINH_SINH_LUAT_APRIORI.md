# QUY TRÌNH SINH LUẬT GỢI Ý MUA KÈM BẰNG THUẬT TOÁN APRIORI (RECOMMENDATION PIPELINE)

Tài liệu này mô tả chi tiết quy trình khai phá dữ liệu, sinh luật gợi ý mua kèm (Cross-selling / Co-purchase) bằng thuật toán **Apriori** và cơ chế cập nhật nguyên tử vào bảng `association_rules`.

---

## I. SƠ ĐỒ QUY TRÌNH XỬ LÝ (PIPELINE)

```mermaid
graph TD
    DB[(Supabase Orders)] -->|1. Lọc đơn completed/delivered| Export[Xuất tập giỏ đồ Baskets]
    Export -->|2. Loại sản phẩm lặp/ngừng bán| Trainer[Khai phá Luật Apriori Python]
    Trainer -->|3. Tính Support, Confidence, Lift| Filter[Bộ lọc An toàn & Loại trùng]
    Filter -->|4. Loại luật tự gợi ý A -> A| RPC[Hàm RPC replace_association_rules]
    RPC -->|5. Cập nhật Nguyên tử Atomic| Rules[(Bảng association_rules)]
```

---

## II. CÁC NGUYÊN TẮC BẢO ĐẢM TRONG THUẬT TOÁN

### 1. Loại bỏ Luật Tự Gợi ý (No Self-Recommendation):
* **Nguyên tắc:** Sản phẩm gợi ý vế sau (`consequent_ids`) **KHÔNG ĐƯỢC PHÉP TRÙNG** với bất kỳ sản phẩm nào thuộc tập vế trước (`antecedent_ids`).
* **Kiểm soát ở Thuật toán Python (`build_rules.py`):**
  ```python
  antecedent = tuple(item for item in itemset if item != consequent)
  ```
* **Kiểm soát ở SQL Database (`17_apriori_publish.sql`):**
  ```sql
  if r.antecedent_ids && r.consequent_ids then
    raise exception 'Invalid association rule: antecedent and consequent overlap';
  end if;
  ```

### 2. Không tạo trùng lặp ngoài ý muốn (Deduplication & Atomic Update):
* Các món trong cùng 1 giỏ được chuẩn hóa thành `frozenset` để loại bỏ việc tính lặp sản phẩm trùng.
* **Cập nhật Nguyên tử (Atomic Replacement):** Khi phát hành luật mới, hàm RPC khóa bảng `association_rules` ở chế độ `EXCLUSIVE MODE`, dọn sạch các luật cũ và ghi nhận duy nhất tập luật chuẩn mới trong một Transaction duy nhất. Không sinh ra dư thừa dòng hay ghi đè lỗi.

### 3. Lưu trữ Chỉ số Kỹ thuật & Thời điểm:
Bảng `association_rules` lưu trữ đầy đủ các giá trị toán học:
* `antecedent_ids`: Tập ID sản phẩm tiền đề (vế trái).
* `consequent_ids`: Tập ID sản phẩm gợi ý (vế phải).
* `support`: Độ hỗ trợ ($0 < \text{support} \le 1$).
* `confidence`: Độ tin cậy ($0 < \text{confidence} \le 1$).
* `lift`: Chỉ số Lift ($\text{lift} > 1$).
* `created_at`: Thời điểm phát hành luật (`now()`).

---

## III. HƯỚNG DẪN THỰC THI SCRIPT SINH LUẬT BẰNG PYTHON

Để chạy quy trình sinh luật từ dữ liệu thực tế trên Supabase và phát hành trực tiếp:

```bash
# Đặt biến môi trường URL và Service Role Key của Supabase
$env:SUPABASE_URL="https://YOUR_PROJECT.supabase.co"
$env:SUPABASE_SERVICE_ROLE_KEY="sb_secret_YOUR_KEY"

# Chạy script khai phá và phát hành nguyên tử
python backend/apriori/build_rules.py --supabase --output backend/apriori/report.json --publish
```

Để chạy kiểm thử Unit Test cho toàn bộ thuật toán:
```bash
python -m unittest discover -s backend/apriori -p "test_*.py" -v
```

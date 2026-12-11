# HỒ SƠ BÀN GIAO DATASET VÀ TÀI LIỆU CHỨC NĂNG GỢI Ý MUA KÈM

**Dự án:** Ứng dụng Di động Mua sắm Thời trang UNIQLO Mobile / Cloud Mobile (Nhóm 23)  
**Ngày bàn giao:** 11/12/2026  

---

## I. DANH MỤC DATASET VÀ BẢNG DỮ LIỆU BÀN GIAO

Bộ dữ liệu chuẩn hóa đã được phát hành và kiểm thử đạt **100% nhất quán**, bao phủ đầy đủ **4 Nhóm Khách Hàng**: Nam (`men`), Nữ (`women`), Trẻ em (`kids`), Em bé (`baby`).

| STT | Tên bảng Database | Tệp SQL Seed / Migration | Số lượng dòng | Mô tả dữ liệu bàn giao |
| :---: | :--- | :--- | :---: | :--- |
| **1** | `branches` | `03_seed.sql` | 3 chi nhánh | `CN01` (Q1), `CN02` (Q7), `CN03` (Thủ Đức) đầy đủ tọa độ GPS & giờ mở cửa |
| **2** | `categories` | `03_seed.sql`, `05_customer_groups.sql` | 16 danh mục | Áo thun, Sơ mi, Váy đầm, Quần tây, Đồ trẻ em, Bodysuit em bé... |
| **3** | `products` | `03_seed.sql`, `26_standardized_products_catalog.sql` | 13 sản phẩm | Mã `AT001`…`BRP001` chuẩn hóa giá, mô tả, chất liệu, form |
| **4** | `product_variants` | `03_seed.sql`, `26_standardized_products_catalog.sql` | 38 SKU | Chuẩn hóa mã `{Mã_SP}-{MÃ_MÀU}-{SIZE}` |
| **5** | `inventory` | `03_seed.sql`, `26_standardized_products_catalog.sql` | 114 dòng | Tồn kho phân bổ tại cả 3 chi nhánh cho mọi SKU |
| **6** | `product_media` | `03_seed.sql`, `26_standardized_products_catalog.sql` | 40 ảnh WebP | Ánh xạ chính xác màu sắc và góc chụp (mặt trước / chi tiết) |
| **7** | `product_reviews` | `12_product_reviews.sql`, `27_product_reviews_seed.sql` | 12 nhận xét | Đánh giá mẫu chuẩn hóa số sao, tags, nhãn màu/size |
| **8** | `association_rules` | `17_apriori_publish.sql` | Động | Tập luật kết hợp mua kèm sinh từ thuật toán Apriori |

---

## II. NGUỒN DỮ LIỆU VÀ TỆP ẢNH STORAGE

1. **Nguồn Dữ liệu Tham chiếu:**
   * Thông tin sản phẩm, chất liệu, form dáng, bảng size và quy chuẩn phối đồ dựa trên Bộ sưu tập **UNIQLO LifeWear Official Catalog**.
2. **Nguồn và Cấu trúc Ảnh Storage (`product-images`):**
   * **Thư mục lưu trữ tệp gốc:** `database/storage/product-images/products/`
   * **Đường dẫn lưu trữ chuẩn:** `products/{Mã_SP}/{mã_màu}/{stt}.webp`
   * **Định dạng:** 100% ảnh WebP tối ưu dung lượng và tốc độ tải trên ứng dụng di động.
   * **Số lượng tệp ảnh bàn giao:** **40 tệp `.webp`** không lỗi, không thiếu, không trùng lặp.

---

## III. DANH SÁCH SCRIPT VÀ CÔNG CỤ ĐÃ XÂY DỰNG

| Loại công cụ | Đường dẫn Script | Chức năng & Nhiệm vụ |
| :--- | :--- | :--- |
| **Sinh tệp ảnh** | `database/scripts/generate_missing_images.mjs` | Tự động khởi tạo tệp ảnh WebP còn thiếu cho sản phẩm mới |
| **Upload Storage** | `database/scripts/upload-product-images.mjs` | Upload toàn bộ tệp ảnh trong thư mục storage lên Supabase |
| **Thuật toán Apriori**| `backend/apriori/build_rules.py` | Khai phá luật kết hợp Apriori & Publish nguyên tử lên database |
| **Unit test Apriori**| `backend/apriori/test_apriori.py` | Kiểm thử 9 kịch bản toán học của thuật toán Apriori |
| **Test Gợi ý Frontend**| `frontend/scripts/recommendations.test.cjs` | Kiểm thử gợi ý mua kèm Apriori & chế độ Fallback phối đồ |
| **Test Ảnh Sản phẩm**| `frontend/scripts/product-images.test.cjs` | Kiểm thử ánh xạ hình ảnh theo màu sắc và hiển thị giỏ hàng |

---

## IV. HƯỚNG DẪN TÁI TẠO HỆ THỐNG TỪ ĐẦU (REPRODUCTION GUIDE)

### Bước 1: Khởi chạy Database & Migrations trên Supabase
1. Mở Supabase SQL Editor.
2. Lần lượt chạy các file migration theo đúng thứ tự tên file từ `01_schema.sql` đến `27_product_reviews_seed.sql`.

### Bước 2: Chuẩn bị và Upload Bộ Ảnh Sản phẩm
1. Chạy script sinh tệp ảnh WebP cục bộ:
   ```bash
   node database/scripts/generate_missing_images.mjs
   ```
2. Upload bộ ảnh lên Bucket public `product-images`:
   ```bash
   $env:SUPABASE_SECRET_KEY="sb_secret_YOUR_KEY"
   node database/scripts/upload-product-images.mjs
   ```

### Bước 3: Chạy Khai phá Luật Gợi ý Apriori và Phát hành
```bash
$env:SUPABASE_URL="https://YOUR_PROJECT.supabase.co"
$env:SUPABASE_SERVICE_ROLE_KEY="sb_secret_YOUR_KEY"

python backend/apriori/build_rules.py --supabase --output backend/apriori/report.json --publish
```

### Bước 4: Chạy Bộ Kiểm thử Tự động (Automated Verification)
```bash
cd frontend
npm run test:recommendations   # Kiểm thử Gợi ý Mua kèm
npm run test:images            # Kiểm thử Ánh xạ Ảnh
npm run test:reviews           # Kiểm thử Đánh giá Bình luận
npm run test:product           # Kiểm thử Mua ngay & Sản phẩm
```

---

## V. HẠN CHẾ CÒN LẠI VÀ HƯỚNG PHÁT TRIỂN TIẾP THEO

1. **Hạn chế đối với Sản phẩm Mới (Cold-Start):**
   * *Hạn chế:* Các sản phẩm mới vừa nhập chưa có lịch sử đơn hàng hoàn tất ➔ Thuật toán Apriori chưa thể sinh luật mua kèm dựa trên dữ liệu lịch sử.
   * *Giải pháp hiện tại:* Ứng dụng tự động kích hoạt chế độ **`fallback`** gợi ý phối đồ khác danh mục theo đúng nhóm đối tượng khách hàng (`men`, `women`, `kids`, `baby`).
2. **Lịch huấn luyện lại Tự động (Automated Re-training Schedule):**
   * *Hạn chế hiện tại:* Script `build_rules.py` được thực thi thủ công hoặc qua lệnh CLI khi cần cập nhật luật.
   * *Hướng phát triển tiếp theo:* Cấu hình GitHub Action / Cron Job chạy định kỳ hàng tuần (ví dụ 02:00 sáng Chủ Nhật) để tự động thu thập đơn hàng mới, huấn luyện lại thuật toán Apriori và cập nhật luật `association_rules` lên Supabase.

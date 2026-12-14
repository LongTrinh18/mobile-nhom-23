# THU THẬP VÀ CHUẨN HÓA DỮ LIỆU SẢN PHẨM (CATALOG DATASET)
**Dự án:** Ứng dụng Di động Mua sắm Thời trang UNIQLO Mobile / Cloud Mobile (Nhóm 23)

---

## I. NGUỒN DỮ LIỆU THAM CHIẾU (DATA SOURCE)
* **Nguồn tham chiếu chính:** Bộ sưu tập thời trang ứng dụng UNIQLO Official LifeWear Catalog (Thông số chất liệu, form dáng `regular`/`slim`/`oversize`, hướng dẫn giặt bảo quản và màu sắc tiêu chuẩn).
* **Quy chuẩn giá:** Số nguyên VND (Giá niêm yết `base_price` và Giá khuyến mãi `sale_price`).

---

## II. BẢNG TỔNG HỢP DANH MỤC & SẢN PHẨM CHUẨN HÓA

### 1. Nhóm Khách Hàng: NAM (`men` / `unisex`)

| Mã SP (Code) | Tên sản phẩm | Danh mục (Category) | Chất liệu (Material) | Form | Giá gốc (VND) | Giá giảm (VND) | Màu sắc (Color Code/Name) | Kích thước (Size) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **AT001** | Áo thun cotton cổ tròn | Áo thun (`ao-thun`) | 100% Cotton | regular | 199.000 | 149.000 | `black` (Đen), `white` (Trắng) | S, M, L |
| **SM001** | Áo sơ mi Oxford dài tay | Áo sơ mi (`so-mi`) | 100% Oxford Cotton | slim | 399.000 | NULL | `blue` (Xanh nhạt) | M, L |
| **AK001** | Áo khoác gió chống nắng | Áo khoác (`ao-khoac`) | 100% Polyester | regular | 499.000 | 399.000 | `navy` (Xanh navy) | M, L |
| **QJ001** | Quần jean slim fit | Quần jean (`quan-jean`) | 98% Cotton, 2% Spandex | slim | 599.000 | NULL | `blue` (Xanh jean) | 30, 31, 32 |
| **QK001** | Quần kaki ống đứng | Quần kaki (`quan-kaki`) | 97% Cotton, 3% Spandex | regular | 499.000 | NULL | `beige` (Be) | 30, 32 |

---

### 2. Nhóm Khách Hàng: NỮ (`women`)

| Mã SP (Code) | Tên sản phẩm | Danh mục (Category) | Chất liệu (Material) | Form | Giá gốc (VND) | Giá giảm (VND) | Màu sắc (Color Code/Name) | Kích thước (Size) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **WSH001** | Áo sơ mi lụa Chiffon nữ | Áo sơ mi nữ (`nu-ao-so-mi`) | 100% Silk Chiffon | regular | 499.000 | 399.000 | `white` (Trắng lụa), `pink` (Hồng thạch) | S, M, L |
| **WDR001** | Váy đầm xòe cổ V duyên dáng | Váy & đầm (`nu-vay-dam`) | 95% Rayon, 5% Spandex | regular | 699.000 | 599.000 | `black` (Đen huyền), `navy` (Xanh navy) | S, M, L |
| **WPT001** | Quần Tây ống rộng thời trang | Quần nữ (`nu-quan`) | 90% Polyester, 10% Viscose| oversize | 599.000 | NULL | `beige` (Be trang nhã), `black` (Đen) | 28, 29, 30 |

---

### 3. Nhóm Khách Hàng: TRẺ EM (`kids`)

| Mã SP (Code) | Tên sản phẩm | Danh mục (Category) | Chất liệu (Material) | Form | Giá gốc (VND) | Giá giảm (VND) | Màu sắc (Color Code/Name) | Kích thước (Size) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **KTS001** | Áo thun hoạ tiết hoạt hình Kid | Áo thun trẻ em (`tre-em-ao-thun`) | 100% Cotton hữu cơ | regular | 149.000 | 119.000 | `yellow` (Vàng tươi), `white` (Trắng) | 110, 120, 130 |
| **KJK001** | Áo khoác phao siêu nhẹ trẻ em | Áo khoác trẻ em (`tre-em-ao-khoac`) | 100% Nylon siêu nhẹ | regular | 399.000 | NULL | `red` (Đỏ đô), `navy` (Xanh navy) | 110, 120, 130 |
| **KPT001** | Quần thun co giãn năng động Kid | Quần trẻ em (`tre-em-quan`) | 95% Cotton, 5% Spandex | regular | 199.000 | 159.000 | `grey` (Xám ghi) | 110, 120, 130 |

---

### 4. Nhóm Khách Hàng: EM BÉ (`baby`)

| Mã SP (Code) | Tên sản phẩm | Danh mục (Category) | Chất liệu (Material) | Form | Giá gốc (VND) | Giá giảm (VND) | Màu sắc (Color Code/Name) | Kích thước (Size) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **BBD001** | Bodysuit cotton mềm mại Baby | Bodysuit em bé (`em-be-bodysuit`)| 100% Cotton sắn chải | regular | 129.000 | 99.000 | `pink` (Hồng phấn), `blue` (Xanh pastel)| 60, 70, 80 |
| **BRP001** | Đồ liền thân Romper cài nút Baby | Đồ liền thân em bé (`em-be-romper`)| 100% Organic Cotton | regular | 179.000 | NULL | `white` (Trắng tinh) | 60, 70, 80 |

---

## III. QUY TẮC LIÊN KẾT HÌNH ẢNH & TỒN KHO

1. **Liên kết hình ảnh (`product_media`):**
   * Bucket public: `'product-images'`
   * Quy tắc lưu trữ path: `products/{code}/{color_code}/{sort_order}.webp`
   * Mọi màu sắc đều có ít nhất 2 ảnh (mặt trước và mặt sau) để đảm bảo trải nghiệm giao diện người dùng chuyên nghiệp.

2. **Khởi tạo Tồn kho Chi nhánh (`inventory`):**
   * Mọi biến thể SKU đều được phân bổ tồn kho khả dụng từ `5` đến `30` sản phẩm tại cả 3 chi nhánh (`CN01` Quận 1, `CN02` Quận 7, `CN03` Thủ Đức).

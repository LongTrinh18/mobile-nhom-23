# THỐNG NHẤT QUY TẮC VÀ MẪU NHẬP DỮ LIỆU (DATABASE B CONTRACT)

Tài liệu này thống nhất các trường, định dạng, quy tắc đặt mã và liên kết hình ảnh khi nhập liệu hàng loạt cho hệ thống **UNIQLO Mobile / Cloud Mobile**.

---

## I. BẢNG QUY TẮC ĐẶT MÃ VÀ ĐỊNH DẠNG HỆ THỐNG

| Bảng (Table) | Trường mã chính | Quy tắc đặt mã (Code Convention) | Ví dụ minh họa |
| :--- | :--- | :--- | :--- |
| **branches** | `code` | `CNxx` (2 chữ số) | `CN01`, `CN02`, `CN03` |
| **categories** | `slug`, `code_prefix` | `slug`: chữ thường nối gạch ngang<br>`code_prefix`: 2 chữ cái in hoa | `slug`: `ao-thun`<br>`code_prefix`: `AT` |
| **products** | `code` | `{code_prefix}{xxx}` (3 chữ số) | `AT001`, `SM001`, `QJ001` |
| **product_variants**| `sku` | `{Mã_SP}-{MÃ_MÀU_IN_HOA}-{SIZE}` | `AT001-BLACK-M`, `SM001-BLUE-L` |
| **product_media** | `path` | `products/{Mã_SP}/{mã_màu}/{stt}.webp` | `products/AT001/black/1.webp` |

---

## II. ĐỊNH DẠNG CÁC TRƯỜNG DỮ LIỆU CHI TIẾT

1. **Giá tiền (`base_price`, `sale_price`):**
   * Đơn vị: **VND** (Số nguyên không âm, không có số thập phân).
   * Ví dụ: `199000`, `399000`, `599000`.
   * Nếu không giảm giá: `sale_price` để `NULL`.

2. **Màu sắc (`color_code`, `color_name`):**
   * `color_code`: Viết bằng tiếng Anh không dấu, chữ thường (`black`, `white`, `blue`, `navy`, `beige`).
   * `color_name`: Viết bằng tiếng Việt có dấu (`Đen`, `Trắng`, `Xanh nhạt`, `Xanh navy`, `Be`).

3. **Size (`size`):**
   * Áo (size chữ): `'XS'`, `'S'`, `'M'`, `'L'`, `'XL'`, `'XXL'`.
   * Quần (size eo): `'28'`, `'29'`, `'30'`, `'31'`, `'32'`, `'33'`, `'34'`, `'36'`.

4. **Giới tính (`gender`):**
   * Các giá trị hợp lệ: `'men'`, `'women'`, `'unisex'`, `'kids'`, `'baby'`.

5. **Hình ảnh (`product_media`):**
   * Bucket: `'product-images'` (Public Access).
   * Ảnh 1 (`sort_order = 1`): Ảnh đại diện chính (mặt trước).
   * Ảnh 2 (`sort_order = 2`): Ảnh chi tiết/mặt sau.

---

## III. MẪU SQL NHẬP THỬ NGUYÊN TỬ (TEST INSERT)

Dưới đây là đoạn lệnh mẫu nhập thử 1 Sản phẩm mới (`SM002`) đảm bảo đúng cấu trúc trước khi tiến hành nhập hàng loạt:

```sql
-- 1. Tạo sản phẩm SM002
insert into public.products (code, name, description, category_id, material, fit, base_price, sale_price)
select 
  'SM002', 
  'Áo sơ mi Caro cổ đúc',
  'Sơ mi họa tiết caro trẻ trung, vải cotton thoáng mát, form regular lịch sự.',
  c.id, 
  '100% Cotton', 
  'regular', 
  450000, 
  399000
from public.categories c where c.slug = 'so-mi'
on conflict (code) do nothing;

-- 2. Tạo 4 biến thể SKU
insert into public.product_variants (product_id, sku, color_code, color_name, size)
select p.id, p.code || '-' || upper(x.color_code) || '-' || x.size, x.color_code, x.color_name, x.size
from (values
  ('SM002', 'white', 'Trắng Caro', 'M'),
  ('SM002', 'white', 'Trắng Caro', 'L'),
  ('SM002', 'blue',  'Xanh Caro',  'M'),
  ('SM002', 'blue',  'Xanh Caro',  'L')
) as x(product_code, color_code, color_name, size)
join public.products p on p.code = x.product_code
on conflict (sku) do nothing;

-- 3. Tạo Tồn kho tại cả 3 chi nhánh
insert into public.inventory (branch_id, variant_id, quantity)
select b.id, v.id, 10
from public.branches b
cross join public.product_variants v
join public.products p on p.id = v.product_id
where p.code = 'SM002'
on conflict (branch_id, variant_id) do nothing;

-- 4. Tạo Liên kết Ảnh trong Storage bucket (product-images)
insert into public.product_media (product_id, color_code, media_type, bucket, path, sort_order)
select distinct p.id, v.color_code, 'image', 'product-images',
       'products/' || p.code || '/' || v.color_code || '/' || n || '.webp', n
from public.product_variants v
join public.products p on p.id = v.product_id
cross join generate_series(1, 2) as n
where p.code = 'SM002'
on conflict do nothing;
```

-- =====================================================================
-- 26_standardized_products_catalog.sql
-- Chuẩn hóa và mở rộng danh mục sản phẩm bao phủ cả 4 nhóm khách hàng:
-- Nam (men), Nữ (women), Trẻ em (kids), Em bé (baby).
-- Đảm bảo mã sản phẩm/SKU duy nhất, liên kết ảnh công khai và tồn kho 3 chi nhánh.
-- =====================================================================

begin;

-- 1. Thêm các Sản phẩm mới cho Nữ, Trẻ em, Em bé
insert into public.products (code, name, description, category_id, material, fit, base_price, sale_price)
select x.code, x.name, x.description, c.id, x.material, x.fit, x.base_price, x.sale_price
from (values
  -- NỮ
  ('WSH001', 'Áo sơ mi lụa Chiffon nữ',
   'Áo sơ mi vải lụa Chiffon mềm rủ, cổ đức thanh lịch, thoáng mát thích hợp mặc công sở.',
   'nu-ao-so-mi', '100% Silk Chiffon', 'regular', 499000, 399000),
  ('WDR001', 'Váy đầm xòe cổ V duyên dáng',
   'Đầm xòe dáng A tôn dáng, vải Rayon mềm mịn co giãn nhẹ, thích hợp dạo phố và đi tiệc.',
   'nu-vay-dam', '95% Rayon, 5% Spandex', 'regular', 699000, 599000),
  ('WPT001', 'Quần Tây ống rộng thời trang',
   'Quần tây nữ cạp cao ống rộng suông thẳng, vải tuyết mưa cao cấp đứng dáng, che khuyết điểm tốt.',
   'nu-quan', '90% Polyester, 10% Viscose', 'oversize', 599000, null),

  -- TRẺ EM (KIDS)
  ('KTS001', 'Áo thun hoạ tiết hoạt hình Kid',
   'Áo thun trẻ em chất liệu cotton hữu cơ an toàn cho da bé, thấm hút mồ hôi tốt khi vận động.',
   'tre-em-ao-thun', '100% Cotton hữu cơ', 'regular', 149000, 119000),
  ('KJK001', 'Áo khoác phao siêu nhẹ trẻ em',
   'Áo khoác phao trẻ em lót bông siêu nhẹ, cản gió giữ ấm tốt, có mũ trùm đầu tiện lợi.',
   'tre-em-ao-khoac', '100% Nylon siêu nhẹ', 'regular', 399000, null),
  ('KPT001', 'Quần thun co giãn năng động Kid',
   'Quần thun trẻ em cạp lưng thun co giãn 4 chiều, chất vải dày dặn giúp bé thoải mái chạy nhảy.',
   'tre-em-quan', '95% Cotton, 5% Spandex', 'regular', 199000, 159000),

  -- EM BÉ (BABY)
  ('BBD001', 'Bodysuit cotton mềm mại Baby',
   'Bodysuit em bé chất vải cotton chải kỹ siêu mềm mại, nút bấm đũng dễ thay tã.',
   'em-be-bodysuit', '100% Cotton sắn chải', 'regular', 129000, 99000),
  ('BRP001', 'Đồ liền thân Romper cài nút Baby',
   'Bộ đồ liền thân em bé vải xô Organic Cotton thoáng khí, kháng khuẩn tự nhiên.',
   'em-be-romper', '100% Organic Cotton', 'regular', 179000, null)
) as x(code, name, description, cat_slug, material, fit, base_price, sale_price)
join public.categories c on c.slug = x.cat_slug
on conflict (code) do nothing;


-- 2. Thêm các Biến thể SKU cho Sản phẩm mới
insert into public.product_variants (product_id, sku, color_code, color_name, size)
select p.id,
       p.code || '-' || upper(x.color_code) || '-' || x.size,
       x.color_code, x.color_name, x.size
from (values
  -- WSH001
  ('WSH001', 'white', 'Trắng lụa', 'S'),
  ('WSH001', 'white', 'Trắng lụa', 'M'),
  ('WSH001', 'pink',  'Hồng thạch', 'S'),
  ('WSH001', 'pink',  'Hồng thạch', 'M'),

  -- WDR001
  ('WDR001', 'black', 'Đen huyền',  'S'),
  ('WDR001', 'black', 'Đen huyền',  'M'),
  ('WDR001', 'navy',  'Xanh navy',  'M'),
  ('WDR001', 'navy',  'Xanh navy',  'L'),

  -- WPT001
  ('WPT001', 'beige', 'Be trang nhã', '28'),
  ('WPT001', 'beige', 'Be trang nhã', '29'),
  ('WPT001', 'black', 'Đen',         '29'),
  ('WPT001', 'black', 'Đen',         '30'),

  -- KTS001
  ('KTS001', 'yellow', 'Vàng tươi', '110'),
  ('KTS001', 'yellow', 'Vàng tươi', '120'),
  ('KTS001', 'white',  'Trắng',     '120'),
  ('KTS001', 'white',  'Trắng',     '130'),

  -- KJK001
  ('KJK001', 'red',  'Đỏ đô',     '110'),
  ('KJK001', 'red',  'Đỏ đô',     '120'),
  ('KJK001', 'navy', 'Xanh navy', '120'),
  ('KJK001', 'navy', 'Xanh navy', '130'),

  -- KPT001
  ('KPT001', 'grey', 'Xám ghi', '110'),
  ('KPT001', 'grey', 'Xám ghi', '120'),
  ('KPT001', 'grey', 'Xám ghi', '130'),

  -- BBD001
  ('BBD001', 'pink', 'Hồng phấn', '60'),
  ('BBD001', 'pink', 'Hồng phấn', '70'),
  ('BBD001', 'blue', 'Xanh pastel', '70'),
  ('BBD001', 'blue', 'Xanh pastel', '80'),

  -- BRP001
  ('BRP001', 'white', 'Trắng tinh', '60'),
  ('BRP001', 'white', 'Trắng tinh', '70'),
  ('BRP001', 'white', 'Trắng tinh', '80')
) as x(product_code, color_code, color_name, size)
join public.products p on p.code = x.product_code
on conflict (sku) do nothing;


-- 3. Cấp Tồn kho cho toàn bộ SKU mới ở cả 3 Chi nhánh
insert into public.inventory (branch_id, variant_id, quantity)
select b.id, v.id, 10
from public.branches b
cross join public.product_variants v
join public.products p on p.id = v.product_id
where p.code in ('WSH001', 'WDR001', 'WPT001', 'KTS001', 'KJK001', 'KPT001', 'BBD001', 'BRP001')
on conflict (branch_id, variant_id) do nothing;


-- 4. Liên kết Hình ảnh sản phẩm trong Storage (product-images bucket)
insert into public.product_media (product_id, color_code, media_type, bucket, path, sort_order)
select distinct p.id, v.color_code, 'image', 'product-images',
       'products/' || p.code || '/' || v.color_code || '/' || n || '.webp', n
from public.product_variants v
join public.products p on p.id = v.product_id
cross join generate_series(1, 2) as n
where p.code in ('WSH001', 'WDR001', 'WPT001', 'KTS001', 'KJK001', 'KPT001', 'BBD001', 'BRP001')
on conflict do nothing;

commit;

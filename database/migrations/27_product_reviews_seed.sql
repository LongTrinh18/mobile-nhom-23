-- =====================================================================
-- 27_product_reviews_seed.sql
-- Seed dữ liệu đánh giá, bình luận và thẻ trải nghiệm mẫu cho các sản phẩm.
-- Phân biệt rõ:
--   1. Dữ liệu tham khảo/mô phỏng (user_id IS NULL)
--   2. Phản hồi khách hàng thật (user_id NOT NULL, sinh ra khi khách dùng app)
-- =====================================================================

begin;

insert into public.product_reviews (product_id, user_id, reviewer_name, rating, content, tags, variant_label)
select p.id, null, x.reviewer_name, x.rating, x.content, x.tags, x.variant_label
from (values
  -- AT001
  ('AT001', 'Nguyễn Minh Anh', 5,
   'Áo thun cotton mặc rất thoải mái, vải chải kỹ thấm hút mồ hôi tốt. Giặt máy vài lần rồi vẫn giữ dáng áo tốt.',
   ARRAY['Mặc vừa vặn', 'Vải mềm mịn', 'Đúng mô tả'], 'Đen · M'),
  ('AT001', 'Trần Văn Đức', 5,
   'Áo phom đẹp, màu trắng sáng không bị mỏng. Giao hàng nhanh và đóng gói cẩn thận.',
   ARRAY['Màu chuẩn', 'Giao hàng nhanh'], 'Trắng · L'),

  -- SM001
  ('SM001', 'Trần Hoàng Long', 5,
   'Áo sơ mi dệt Oxford phom slim phom rất chuẩn, mặc đi làm rất lịch sự và chỉn chu.',
   ARRAY['Đúng mô tả', 'Sang trọng', 'Vừa vặn'], 'Xanh nhạt · L'),

  -- AK001
  ('AK001', 'Lê Quốc Bảo', 4,
   'Áo khoác mỏng nhẹ, gấp gọn mang đi làm hàng ngày rất tiện. Cản gió tốt trong thời tiết se lạnh.',
   ARRAY['Mỏng nhẹ', 'Chống nắng tốt'], 'Xanh navy · L'),

  -- QJ001
  ('QJ001', 'Đặng Tiến Dũng', 5,
   'Quần jean co giãn nhẹ mặc di chuyển thoải mái. Màu xanh wash cổ điển đẹp hơn trên ảnh.',
   ARRAY['Co giãn tốt', 'Đúng mô tả'], 'Xanh jean · 31'),

  -- WSH001
  ('WSH001', 'Phạm Thùy Linh', 5,
   'Sơ mi lụa Chiffon mặc rất mát và rủ form. Màu trắng lụa rất tôn da.',
   ARRAY['Vải lụa mịn', 'Đẹp như ảnh', 'Tôn da'], 'Trắng lụa · S'),

  -- WDR001
  ('WDR001', 'Đỗ Mai Phương', 5,
   'Đầm dáng xòe A tôn dáng cực kỳ. Chất vải co giãn nhẹ mặc dạo phố hay đi tiệc đều xinh.',
   ARRAY['Tôn dáng', 'Mềm mịn', 'Sang trọng'], 'Đen huyền · M'),

  -- WPT001
  ('WPT001', 'Nguyễn Khánh Hà', 5,
   'Quần tây cạp cao suông thẳng giấu khuyết điểm chân rất tốt. Vải tuyết mưa đứng dáng.',
   ARRAY['Tôn dáng', 'Vải đứng phom'], 'Be trang nhã · 29'),

  -- KTS001
  ('KTS001', 'Chị Hoàng Yến', 5,
   'Bé nhà mình rất thích hình in cartoon. Vải cotton mềm mát không gây ngứa da bé.',
   ARRAY['An toàn cho bé', 'Màu đẹp', 'Thấm mồ hôi'], 'Vàng tươi · 120'),

  -- KJK001
  ('KJK001', 'Anh Vũ Nam', 5,
   'Áo khoác phao siêu nhẹ, giữ ấm tốt cho bé đi học buổi sáng. Có mũ trùm tiện lợi.',
   ARRAY['Siêu nhẹ', 'Giữ ấm tốt'], 'Đỏ đô · 120'),

  -- BBD001
  ('BBD001', 'Mẹ Bé Tôm', 5,
   'Bodysuit cài đũng rất tiện khi thay tã cho bé. Chất vải cotton thoáng mát không lo rôm sảy.',
   ARRAY['Mềm mại', 'Nút bấm tiện', 'An toàn'], 'Hồng phấn · 70')
) as x(product_code, reviewer_name, rating, content, tags, variant_label)
join public.products p on p.code = x.product_code
where not exists (
  select 1 from public.product_reviews r
  where r.product_id = p.id and r.reviewer_name = x.reviewer_name and r.user_id is null
);

commit;

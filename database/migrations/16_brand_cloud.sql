-- =====================================================================
-- 16_brand_cloud.sql — đổi tên thương hiệu từ UNIQLO sang Cloud
--   • Thêm mã giảm giá CLOUD10 (giống UNIQLO10: giảm 10% tiền hàng, mọi đơn).
--   • Tắt UNIQLO10: không dùng cho đơn mới, nhưng vẫn giữ lại vì các đơn cũ
--     tham chiếu tới mã này (orders.voucher_code → vouchers.code).
-- Chạy lại nhiều lần được.
-- =====================================================================
begin;

insert into public.vouchers (code, description, discount_type, discount_value, applies_to, is_active)
values ('CLOUD10', 'Giảm 10% tiền hàng', 'percent', 10, 'all', true)
on conflict (code) do update set
  description = excluded.description, discount_type = excluded.discount_type,
  discount_value = excluded.discount_value, applies_to = excluded.applies_to, is_active = true;

update public.vouchers set is_active = false where code = 'UNIQLO10';

commit;

-- Kiểm tra:
--   select code, is_active from public.vouchers order by code;   -- CLOUD10 true, FREESHIP true, UNIQLO10 false

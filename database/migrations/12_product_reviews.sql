-- =====================================================================
-- 12_product_reviews.sql — Khách tự đánh giá sản phẩm đã nhận
-- Chạy SAU 01 → 11 (đúng thứ tự tên file), trong Supabase SQL Editor.
-- Cả file là một transaction: lỗi ở đâu thì không có gì thay đổi.
-- Chạy lại nhiều lần vẫn an toàn (if not exists / create or replace).
--
-- Thay quy định QD04 ("khách không tự viết đánh giá"):
--  1. Chỉ khách đã NHẬN sản phẩm (đơn completed / delivered) mới đánh giá được.
--  2. Mỗi khách 1 đánh giá cho mỗi sản phẩm; gửi lại = sửa. Ghi qua hàm.
--  3. Đánh giá lưu màu · size đã mua và đơn hàng; tối đa 1000 ký tự, 5 thẻ.
--  4. Admin ẩn được đánh giá (is_hidden): người khác không thấy, chủ đánh giá vẫn thấy.
--  5. View product_rating_summary: trung bình, số lượt, phân bố 1–5 sao.
--     v_product_catalog (file 05) không tính đánh giá đã ẩn.
--  Đánh giá mẫu cũ (user_id null) giữ nguyên.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1. Cột mới
-- ---------------------------------------------------------------------
alter table public.product_reviews
  add column if not exists order_id      uuid references public.orders(id) on delete set null,
  add column if not exists variant_id    uuid references public.product_variants(id) on delete set null,
  add column if not exists variant_label text,                         -- "Đen · M" lúc mua
  add column if not exists tags          text[] not null default '{}',
  add column if not exists is_hidden     boolean not null default false,
  add column if not exists updated_at    timestamptz;

alter table public.product_reviews drop constraint if exists product_reviews_content_length;
alter table public.product_reviews add constraint product_reviews_content_length
  check (content is null or char_length(content) <= 1000);
alter table public.product_reviews drop constraint if exists product_reviews_tags_limit;
alter table public.product_reviews add constraint product_reviews_tags_limit
  check (cardinality(tags) <= 5);

create unique index if not exists product_reviews_one_per_user_idx
  on public.product_reviews(user_id, product_id) where user_id is not null;
create index if not exists product_reviews_product_created_idx
  on public.product_reviews(product_id, created_at desc);


-- ---------------------------------------------------------------------
-- 2. Quyền xem: ẩn đánh giá bị admin ẩn (trừ với chính người viết và admin)
-- ---------------------------------------------------------------------
drop policy if exists "reviews: mọi người xem" on public.product_reviews;
drop policy if exists "reviews: xem đánh giá đang hiện" on public.product_reviews;
create policy "reviews: xem đánh giá đang hiện"
  on public.product_reviews for select to anon, authenticated
  using (not is_hidden or user_id = auth.uid() or public.is_admin());
-- policy "reviews: admin quản lý" (file 05) giữ nguyên: admin nhập đánh giá mẫu.


-- ---------------------------------------------------------------------
-- 3. Tổng hợp sao theo sản phẩm (không tính đánh giá đã ẩn)
-- ---------------------------------------------------------------------
create or replace view public.product_rating_summary
with (security_invoker = true)
as
select r.product_id,
       count(*)::int                                        as review_count,
       round(avg(r.rating), 1)                              as rating_avg,
       count(*) filter (where r.rating = 5)::int            as star_5,
       count(*) filter (where r.rating = 4)::int            as star_4,
       count(*) filter (where r.rating = 3)::int            as star_3,
       count(*) filter (where r.rating = 2)::int            as star_2,
       count(*) filter (where r.rating = 1)::int            as star_1,
       count(*) filter (where nullif(btrim(r.content), '') is not null)::int as with_content
from public.product_reviews r
where not r.is_hidden
group by r.product_id;
grant select on public.product_rating_summary to anon, authenticated;

-- v_product_catalog: giữ nguyên cột của file 05, chỉ bỏ đánh giá đã ẩn khỏi trung bình
create or replace view public.v_product_catalog
with (security_invoker = true)
as
select
  p.id,
  p.code,
  p.name,
  p.description,
  p.material,
  p.fit,
  c.id                                     as category_id,
  c.slug                                   as category_slug,
  c.name                                   as category_name,
  c.gender,
  p.base_price,
  p.sale_price,
  coalesce(p.sale_price, p.base_price)     as final_price,
  p.sale_price is not null                 as is_on_sale,
  thumb.bucket                             as thumbnail_bucket,
  thumb.path                               as thumbnail_path,
  coalesce(stock.total_available, 0)       as total_available,
  p.created_at,
  p.customer_group,
  rv.rating_avg,
  coalesce(rv.rating_count, 0)             as rating_count,
  case when p.sale_price is not null
       then round(100.0 * (p.base_price - p.sale_price) / p.base_price)::int
       else 0 end                          as discount_percent
from public.products p
join public.categories c on c.id = p.category_id
left join lateral (
  select m.bucket, m.path
  from public.product_media m
  where m.product_id = p.id and m.media_type = 'image'
  order by m.sort_order, m.color_code nulls first
  limit 1
) thumb on true
left join lateral (
  select sum(i.quantity - i.reserved_quantity)::int as total_available
  from public.inventory i
  join public.product_variants v on v.id = i.variant_id
  join public.branches b         on b.id = i.branch_id
  where v.product_id = p.id and v.is_active and b.is_active
) stock on true
left join lateral (
  select round(avg(r.rating), 1)  as rating_avg,
         count(*)::int            as rating_count
  from public.product_reviews r
  where r.product_id = p.id and not r.is_hidden
) rv on true
where p.is_active;


-- ---------------------------------------------------------------------
-- 4. Sản phẩm khách đã nhận (để đánh giá): mỗi sản phẩm 1 dòng, lấy lần nhận gần nhất
-- ---------------------------------------------------------------------
create or replace function public.get_my_reviewable_items()
returns table (
  product_id     uuid,
  product_name   text,
  variant_id     uuid,
  variant_label  text,
  color_code     text,
  order_id       uuid,
  order_code     text,
  received_at    timestamptz,
  review_id      uuid,
  rating         int
)
language sql
stable
security definer
set search_path = public
as $$
  select distinct on (oi.product_id)
         oi.product_id, p.name, oi.variant_id, v.color_name || ' · ' || v.size, v.color_code,
         o.id, o.order_code, coalesce(o.completed_at, o.updated_at),
         r.id, r.rating
  from public.orders o
  join public.order_items oi       on oi.order_id = o.id
  join public.products p           on p.id = oi.product_id
  join public.product_variants v   on v.id = oi.variant_id
  left join public.product_reviews r on r.product_id = oi.product_id and r.user_id = auth.uid()
  where o.user_id = auth.uid()
    and o.status in ('completed', 'delivered')
  order by oi.product_id, coalesce(o.completed_at, o.updated_at) desc;
$$;


-- ---------------------------------------------------------------------
-- 5. Viết / sửa đánh giá
-- ---------------------------------------------------------------------
create or replace function public.submit_product_review(
  p_product_id  uuid,
  p_rating      int,
  p_content     text   default null,
  p_tags        text[] default '{}'
)
returns public.product_reviews
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user    uuid := auth.uid();
  v_name    text;
  v_item    record;
  v_content text := nullif(btrim(coalesce(p_content, '')), '');
  v_tags    text[];
  v_row     public.product_reviews;
begin
  if v_user is null then
    raise exception 'NOT_AUTHENTICATED: Vui lòng đăng nhập';
  end if;
  if p_rating is null or p_rating not between 1 and 5 then
    raise exception 'INVALID_REQUEST: Số sao phải từ 1 đến 5';
  end if;
  if v_content is not null and char_length(v_content) > 1000 then
    raise exception 'INVALID_REQUEST: Nhận xét tối đa 1000 ký tự';
  end if;
  select coalesce(array_agg(distinct left(btrim(t), 30)) filter (where nullif(btrim(t), '') is not null), '{}')
    into v_tags from unnest(coalesce(p_tags, '{}')) t;
  if cardinality(v_tags) > 5 then
    raise exception 'INVALID_REQUEST: Tối đa 5 thẻ';
  end if;

  select full_name into v_name from public.profiles where id = v_user;
  select i.order_id, i.variant_id, i.variant_label into v_item
  from public.get_my_reviewable_items() i
  where i.product_id = p_product_id;
  if v_item.order_id is null then
    raise exception 'NOT_PURCHASED: Bạn chỉ đánh giá được sản phẩm đã nhận hàng';
  end if;

  insert into public.product_reviews
    (product_id, user_id, reviewer_name, rating, content, tags, order_id, variant_id, variant_label)
  values
    (p_product_id, v_user, coalesce(v_name, 'Khách hàng'), p_rating, v_content, v_tags, v_item.order_id, v_item.variant_id, v_item.variant_label)
  on conflict (user_id, product_id) where user_id is not null do update
    set rating        = excluded.rating,
        content       = excluded.content,
        tags          = excluded.tags,
        reviewer_name = excluded.reviewer_name,
        order_id      = excluded.order_id,
        variant_id    = excluded.variant_id,
        variant_label = excluded.variant_label,
        updated_at    = now()
  returning * into v_row;
  return v_row;
end;
$$;

create or replace function public.delete_my_review(p_product_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED: Vui lòng đăng nhập';
  end if;
  delete from public.product_reviews where user_id = auth.uid() and product_id = p_product_id;
end;
$$;

-- Admin ẩn / hiện một đánh giá (spam, ngôn từ không phù hợp)
create or replace function public.set_review_hidden(p_review_id uuid, p_hidden boolean)
returns public.product_reviews
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.product_reviews;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN: Chỉ quản trị viên được ẩn đánh giá';
  end if;
  update public.product_reviews set is_hidden = coalesce(p_hidden, true) where id = p_review_id returning * into v_row;
  if v_row.id is null then
    raise exception 'INVALID_REQUEST: Không tìm thấy đánh giá';
  end if;
  return v_row;
end;
$$;

revoke execute on function public.get_my_reviewable_items()                         from public, anon;
revoke execute on function public.submit_product_review(uuid, int, text, text[])    from public, anon;
revoke execute on function public.delete_my_review(uuid)                            from public, anon;
revoke execute on function public.set_review_hidden(uuid, boolean)                  from public, anon;
grant execute on function public.get_my_reviewable_items()                          to authenticated;
grant execute on function public.submit_product_review(uuid, int, text, text[])     to authenticated;
grant execute on function public.delete_my_review(uuid)                             to authenticated;
grant execute on function public.set_review_hidden(uuid, boolean)                   to authenticated;

commit;

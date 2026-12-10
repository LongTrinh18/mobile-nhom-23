-- Product administration: apply after 18_admin_workspace.sql.
-- Preserve identifiers, historical order snapshots and Storage objects.
begin;

alter table public.products add column if not exists version integer not null default 1;
alter table public.product_media add column if not exists is_active boolean not null default true;
alter table public.order_items
  add column if not exists product_code_snapshot text,
  add column if not exists product_name_snapshot text,
  add column if not exists sku_snapshot text,
  add column if not exists color_code_snapshot text,
  add column if not exists color_name_snapshot text,
  add column if not exists size_snapshot text,
  add column if not exists image_bucket_snapshot text,
  add column if not exists image_path_snapshot text;

-- Legacy orders can only be backfilled from the catalog available at upgrade time.
update public.order_items oi set
  product_code_snapshot=p.code,product_name_snapshot=p.name,sku_snapshot=v.sku,
  color_code_snapshot=v.color_code,color_name_snapshot=v.color_name,size_snapshot=v.size,
  image_bucket_snapshot=(select m.bucket from public.product_media m where m.product_id=p.id
    and m.media_type='image' and m.is_active
    order by case when m.color_code=v.color_code then 0 when m.color_code is null then 1 else 2 end,m.sort_order,m.id limit 1),
  image_path_snapshot=(select m.path from public.product_media m where m.product_id=p.id
    and m.media_type='image' and m.is_active
    order by case when m.color_code=v.color_code then 0 when m.color_code is null then 1 else 2 end,m.sort_order,m.id limit 1)
from public.product_variants v join public.products p on p.id=v.product_id
where oi.variant_id=v.id and oi.product_name_snapshot is null;

create or replace function public.snapshot_order_catalog()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $fn$
declare v public.product_variants; p public.products; m public.product_media;
begin
  if tg_op='UPDATE' then
    if row(new.product_code_snapshot,new.product_name_snapshot,new.sku_snapshot,new.color_code_snapshot,
      new.color_name_snapshot,new.size_snapshot,new.image_bucket_snapshot,new.image_path_snapshot)
      is distinct from row(old.product_code_snapshot,old.product_name_snapshot,old.sku_snapshot,old.color_code_snapshot,
      old.color_name_snapshot,old.size_snapshot,old.image_bucket_snapshot,old.image_path_snapshot) then
      raise exception 'HISTORY_READ_ONLY: Không sửa thông tin danh mục trong đơn đã đặt';
    end if;
    return new;
  end if;
  select * into v from public.product_variants where id=new.variant_id;
  select * into p from public.products where id=v.product_id for share;
  select * into v from public.product_variants where id=new.variant_id for share;
  if v.id is null or p.id is null or new.product_id<>p.id then
    raise exception 'INVALID_REQUEST: SKU không thuộc sản phẩm';
  end if;
  select * into m from public.product_media where product_id=p.id and media_type='image' and is_active
    order by case when color_code=v.color_code then 0 when color_code is null then 1 else 2 end,sort_order,id limit 1;
  new.product_code_snapshot:=p.code; new.product_name_snapshot:=p.name; new.sku_snapshot:=v.sku;
  new.color_code_snapshot:=v.color_code; new.color_name_snapshot:=v.color_name; new.size_snapshot:=v.size;
  new.image_bucket_snapshot:=m.bucket; new.image_path_snapshot:=m.path;
  return new;
end; $fn$;
drop trigger if exists order_items_snapshot_catalog on public.order_items;
create trigger order_items_snapshot_catalog before insert or update on public.order_items
for each row execute function public.snapshot_order_catalog();

create or replace function public.prevent_catalog_delete()
returns trigger language plpgsql set search_path=public,pg_temp as $fn$
begin
  raise exception 'CATALOG_DELETE_FORBIDDEN: Dùng ngừng kinh doanh hoặc gỡ ảnh, không xóa dữ liệu danh mục';
end; $fn$;
drop trigger if exists products_no_hard_delete on public.products;
create trigger products_no_hard_delete before delete on public.products for each row execute function public.prevent_catalog_delete();
drop trigger if exists variants_no_hard_delete on public.product_variants;
create trigger variants_no_hard_delete before delete on public.product_variants for each row execute function public.prevent_catalog_delete();
drop trigger if exists media_no_hard_delete on public.product_media;
create trigger media_no_hard_delete before delete on public.product_media for each row execute function public.prevent_catalog_delete();

-- All authenticated catalog mutations use the validated, versioned RPC below.
revoke insert,update,delete,truncate on public.products,public.product_variants,public.product_media from anon,authenticated;
drop policy if exists "variants: mọi người xem SKU đang bán" on public.product_variants;
create policy "variants: mọi người xem SKU đang bán" on public.product_variants for select to anon,authenticated using (
  public.is_admin() or (is_active and exists(select 1 from public.products p where p.id=product_id and p.is_active))
);
drop policy if exists "media: mọi người xem" on public.product_media;
create policy "media: mọi người xem" on public.product_media for select to anon,authenticated using (
  public.is_admin() or (is_active and exists(select 1 from public.products p where p.id=product_id and p.is_active))
);

create or replace function public._require_catalog_admin()
returns void language plpgsql stable security definer set search_path=public,pg_temp as $fn$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'FORBIDDEN: Chỉ Admin được quản lý danh mục' using errcode='42501';
  end if;
end; $fn$;

create or replace function public.get_admin_product_options()
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $fn$
begin
  perform public._require_catalog_admin();
  return (select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'size_type',size_type,
    'customer_group',customer_group) order by sort_order,name),'[]'::jsonb) from public.categories);
end; $fn$;

create or replace function public.get_admin_products(
  p_search text default null,p_active boolean default null,p_limit integer default 25,p_offset integer default 0
) returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $fn$
begin
  perform public._require_catalog_admin();
  return (with filtered as (
    select p.*,c.name as category_name,
      (select count(*) from public.product_variants v where v.product_id=p.id) as variant_count,
      (select count(*) from public.product_variants v where v.product_id=p.id and v.is_active) as active_variant_count,
      (select m.path from public.product_media m where m.product_id=p.id and m.media_type='image' and m.is_active
       order by m.sort_order,m.id limit 1) as image_path
    from public.products p join public.categories c on c.id=p.category_id
    where (p_active is null or p.is_active=p_active)
      and (nullif(btrim(p_search),'') is null or p.name ilike '%'||btrim(p_search)||'%'
        or p.code ilike '%'||btrim(p_search)||'%' or exists(select 1 from public.product_variants v
          where v.product_id=p.id and v.sku ilike '%'||btrim(p_search)||'%'))
  ), page as (select * from filtered order by created_at desc,id
    limit greatest(1,least(coalesce(p_limit,25),100)) offset greatest(coalesce(p_offset,0),0))
  select jsonb_build_object('total',(select count(*) from filtered),
    'items',coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc,id) from page),'[]'::jsonb)));
end; $fn$;

create or replace function public.get_admin_product(p_product_id uuid)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $fn$
declare result jsonb;
begin
  perform public._require_catalog_admin();
  select to_jsonb(p)||jsonb_build_object(
    'has_transactions',exists(select 1 from public.order_items oi where oi.product_id=p.id),
    'variants',(select coalesce(jsonb_agg(to_jsonb(v)||jsonb_build_object('has_transactions',
      exists(select 1 from public.order_items oi where oi.variant_id=v.id)) order by v.sku),'[]'::jsonb)
      from public.product_variants v where v.product_id=p.id),
    'media',(select coalesce(jsonb_agg(to_jsonb(m) order by m.sort_order,m.id),'[]'::jsonb)
      from public.product_media m where m.product_id=p.id and m.media_type='image' and m.is_active)
  ) into result from public.products p where p.id=p_product_id;
  if result is null then raise exception 'PRODUCT_NOT_FOUND: Không tìm thấy sản phẩm' using errcode='P0002'; end if;
  return result;
end; $fn$;

create or replace function public.admin_save_product(
  p_product jsonb,p_variants jsonb,p_media jsonb,p_expected_version integer default null
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $fn$
declare
  pid uuid; cat public.categories; existing public.products;
  item jsonb; vid uuid; mid uuid; known public.product_media;
  cost integer; discount integer; seen_ids uuid[]:='{}'; media_ids uuid[]:='{}';
begin
  perform public._require_catalog_admin();
  if jsonb_typeof(p_product) is distinct from 'object'
    or jsonb_typeof(p_variants) is distinct from 'array' or jsonb_typeof(p_media) is distinct from 'array' then
    raise exception 'INVALID_REQUEST: Dữ liệu danh mục không hợp lệ';
  end if;
  if jsonb_array_length(p_variants)>200 or jsonb_array_length(p_media)>30 then
    raise exception 'INVALID_REQUEST: Tối đa 200 SKU và 30 ảnh cho một sản phẩm';
  end if;
  pid:=(p_product->>'id')::uuid;
  if pid is null or coalesce(btrim(p_product->>'code'),'')!~'^[A-Z0-9][A-Z0-9_-]{0,63}$'
    or length(coalesce(btrim(p_product->>'name'),'')) not between 2 and 200
    or coalesce(p_product->>'fit','') not in ('regular','slim','oversize')
    or jsonb_typeof(p_product->'is_active') is distinct from 'boolean'
    or length(coalesce(p_product->>'description',''))>10000 or length(coalesce(p_product->>'material',''))>500 then
    raise exception 'INVALID_REQUEST: Kiểm tra mã, tên, form và trạng thái sản phẩm';
  end if;
  if coalesce(p_product->>'base_price','')!~'^[0-9]{1,10}$'
    or (p_product->>'base_price')::numeric not between 1 and 2147483647 then
    raise exception 'INVALID_PRICE: Giá gốc phải là số nguyên VND dương';
  end if;
  cost:=(p_product->>'base_price')::integer;
  if p_product->>'sale_price' is not null then
    if (p_product->>'sale_price')!~'^[0-9]{1,10}$'
      or (p_product->>'sale_price')::numeric not between 1 and cost then
      raise exception 'INVALID_PRICE: Giá khuyến mãi phải lớn hơn 0 và không vượt giá gốc';
    end if;
    discount:=(p_product->>'sale_price')::integer;
  end if;
  select * into cat from public.categories where id=(p_product->>'category_id')::uuid;
  if cat.id is null then raise exception 'INVALID_REQUEST: Chọn danh mục hợp lệ'; end if;
  select * into existing from public.products where id=pid for update;
  if existing.id is null then
    if p_expected_version is not null then raise exception 'VERSION_CONFLICT: Sản phẩm không còn tồn tại'; end if;
    insert into public.products(id,code,name,description,category_id,material,fit,base_price,sale_price,customer_group,is_active)
    values(pid,btrim(p_product->>'code'),btrim(p_product->>'name'),nullif(btrim(p_product->>'description'),''),
      cat.id,nullif(btrim(p_product->>'material'),''),p_product->>'fit',cost,discount,cat.customer_group,(p_product->>'is_active')::boolean);
  else
    if p_expected_version is null or existing.version<>p_expected_version then
      raise exception 'VERSION_CONFLICT: Sản phẩm đã được cập nhật. Tải lại trước khi lưu';
    end if;
    update public.products set code=btrim(p_product->>'code'),name=btrim(p_product->>'name'),
      description=nullif(btrim(p_product->>'description'),''),category_id=cat.id,material=nullif(btrim(p_product->>'material'),''),
      fit=p_product->>'fit',base_price=cost,sale_price=discount,customer_group=cat.customer_group,
      is_active=(p_product->>'is_active')::boolean,version=version+1 where id=pid;
  end if;
  for item in select value from jsonb_array_elements(p_variants) loop
    vid:=(item->>'id')::uuid;
    if vid is null or vid=any(seen_ids)
      or coalesce(btrim(item->>'sku'),'')!~'^[A-Z0-9][A-Z0-9_-]{0,99}$'
      or coalesce(btrim(item->>'color_code'),'')!~'^[a-z0-9][a-z0-9_-]{0,63}$'
      or length(coalesce(btrim(item->>'color_name'),'')) not between 1 and 80
      or jsonb_typeof(item->'is_active') is distinct from 'boolean' then
      raise exception 'INVALID_VARIANT: Kiểm tra mã SKU, mã màu và tên màu';
    end if;
    if (cat.size_type='letter' and coalesce(item->>'size','') not in ('XXS','XS','S','M','L','XL','XXL'))
      or (cat.size_type='waist' and coalesce(item->>'size','')!~'^(2[89]|3[0-6])$')
      or (cat.size_type='height' and (coalesce(item->>'size','')!~'^(6[0-9]|[7-9][0-9]|1[0-5][0-9]|160)$')) then
      raise exception 'INVALID_VARIANT: Size không phù hợp danh mục (chữ, eo 28–36 hoặc chiều cao 60–160)';
    end if;
    if exists(select 1 from public.product_variants where id=vid and product_id<>pid) then
      raise exception 'INVALID_VARIANT: Không chuyển SKU giữa các sản phẩm';
    end if;
    seen_ids:=array_append(seen_ids,vid);
    insert into public.product_variants(id,product_id,sku,color_code,color_name,size,is_active)
    values(vid,pid,btrim(item->>'sku'),btrim(item->>'color_code'),btrim(item->>'color_name'),item->>'size',(item->>'is_active')::boolean)
    on conflict(id) do update set sku=excluded.sku,color_code=excluded.color_code,color_name=excluded.color_name,
      size=excluded.size,is_active=excluded.is_active;
  end loop;
  -- Omitted existing SKUs are retained, never deleted.
  if exists(select 1 from public.product_variants where product_id=pid group by color_code having count(distinct color_name)>1) then
    raise exception 'INVALID_VARIANT: Tên màu phải thống nhất cho cùng mã màu';
  end if;
  if exists(select 1 from public.product_variants v where v.product_id=pid and (
    (cat.size_type='letter' and v.size not in ('XXS','XS','S','M','L','XL','XXL')) or
    (cat.size_type='waist' and v.size!~'^(2[89]|3[0-6])$') or
    (cat.size_type='height' and v.size!~'^(6[0-9]|[7-9][0-9]|1[0-5][0-9]|160)$'))) then
    raise exception 'INVALID_VARIANT: Các SKU hiện có không phù hợp danh mục mới';
  end if;
  for item in select value from jsonb_array_elements(p_media) loop
    mid:=(item->>'id')::uuid;
    select * into known from public.product_media where id=mid;
    if mid is null or mid=any(media_ids) or (known.id is not null and (known.product_id<>pid or known.media_type<>'image')) then
      raise exception 'INVALID_MEDIA: Ảnh không thuộc sản phẩm';
    end if;
    if nullif(item->>'color_code','') is not null and not exists(select 1 from public.product_variants
      where product_id=pid and color_code=item->>'color_code') then
      raise exception 'INVALID_MEDIA: Màu ảnh phải thuộc một SKU của sản phẩm';
    end if;
    if coalesce(item->>'sort_order','')!~'^[0-9]{1,5}$' then raise exception 'INVALID_MEDIA: Thứ tự ảnh không hợp lệ'; end if;
    -- An existing object cannot be repointed. A replacement receives a new UUID/path.
    if known.id is not null then
      if known.path is distinct from item->>'path' or known.bucket<>'product-images' then
        raise exception 'INVALID_MEDIA: Tải ảnh thay thế thành tệp mới';
      end if;
    else
      if coalesce(item->>'path','')!~('^products/'||pid::text||'/[0-9a-f-]{36}\.(jpg|png|webp)$')
        or not exists(select 1 from storage.objects where bucket_id='product-images' and name=item->>'path') then
        raise exception 'INVALID_MEDIA: Cần tải ảnh hợp lệ lên trước khi lưu';
      end if;
    end if;
    if (known.id is null or known.source_url is not null or item->>'source_url' is not null) and
      (length(coalesce(btrim(item->>'source_url'),'')) not between 1 and 2000
       or length(coalesce(btrim(item->>'license'),'')) not between 1 and 200) then
      raise exception 'INVALID_MEDIA: Ảnh mới cần nguồn và quyền sử dụng';
    end if;
    media_ids:=array_append(media_ids,mid);
    insert into public.product_media(id,product_id,color_code,media_type,bucket,path,sort_order,source_url,license,is_active)
    values(mid,pid,nullif(item->>'color_code',''),'image','product-images',item->>'path',(item->>'sort_order')::integer,
      nullif(btrim(item->>'source_url'),''),nullif(btrim(item->>'license'),''),true)
    on conflict(id) do update set color_code=excluded.color_code,sort_order=excluded.sort_order,
      source_url=excluded.source_url,license=excluded.license,is_active=true;
  end loop;
  update public.product_media set is_active=false where product_id=pid and media_type='image' and not(id=any(media_ids));
  return public.get_admin_product(pid);
exception
  when unique_violation then raise exception 'DUPLICATE_CATALOG: Mã sản phẩm, SKU hoặc cặp màu/size đã tồn tại';
  when invalid_text_representation or numeric_value_out_of_range then raise exception 'INVALID_REQUEST: Mã hoặc số liệu danh mục không hợp lệ';
end; $fn$;

-- Keep referenced originals immutable, including archived images and order snapshots.
create or replace function public.catalog_file_referenced(p_bucket text,p_path text)
returns boolean language sql stable security definer set search_path=public,pg_temp as $fn$
  select exists(select 1 from public.product_media where bucket=p_bucket and path=p_path)
    or exists(select 1 from public.order_items where image_bucket_snapshot=p_bucket and image_path_snapshot=p_path);
$fn$;

drop policy if exists "storage: admin upload ảnh/video sản phẩm" on storage.objects;
create policy "storage: admin upload ảnh/video sản phẩm" on storage.objects for insert to authenticated with check (
  public.is_admin() and (bucket_id='product-video' or (bucket_id='product-images'
    and name ~ '^products/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'))
);
drop policy if exists "storage: admin sửa ảnh/video sản phẩm" on storage.objects;
create policy "storage: admin sửa ảnh/video sản phẩm" on storage.objects for update to authenticated
using (public.is_admin() and bucket_id='product-video') with check (public.is_admin() and bucket_id='product-video');
drop policy if exists "storage: immutable product image files" on storage.objects;
create policy "storage: immutable product image files" on storage.objects as restrictive for update to authenticated
using (bucket_id<>'product-images') with check (bucket_id<>'product-images');
drop policy if exists "storage: admin xóa ảnh/video sản phẩm" on storage.objects;
create policy "storage: admin xóa ảnh/video sản phẩm" on storage.objects for delete to authenticated
using (public.is_admin() and bucket_id in ('product-images','product-video') and not public.catalog_file_referenced(bucket_id,name));
drop policy if exists "storage: retain referenced product files" on storage.objects;
create policy "storage: retain referenced product files" on storage.objects as restrictive for delete to authenticated
using (bucket_id not in ('product-images','product-video') or not public.catalog_file_referenced(bucket_id,name));
drop policy if exists "storage: admin inspect catalog files" on storage.objects;
create policy "storage: admin inspect catalog files" on storage.objects for select to authenticated
using (public.is_admin() and bucket_id in ('product-images','product-video'));

do $fn$ begin
  if to_regclass('storage.buckets') is not null then
    update storage.buckets set file_size_limit=5242880,
      allowed_mime_types=array['image/jpeg','image/png','image/webp']
    where id='product-images';
  end if;
end; $fn$;


create or replace view public.v_product_catalog with (security_invoker = true) as
select p.id,p.code,p.name,p.description,p.material,p.fit,
  c.id as category_id,c.slug as category_slug,c.name as category_name,c.gender,
  p.base_price,p.sale_price,coalesce(p.sale_price,p.base_price) as final_price,
  p.sale_price is not null as is_on_sale,thumb.bucket as thumbnail_bucket,thumb.path as thumbnail_path,
  coalesce(stock.total_available,0) as total_available,p.created_at,p.customer_group,
  rv.rating_avg,coalesce(rv.rating_count,0) as rating_count,
  case when p.sale_price is not null then round(100.0*(p.base_price-p.sale_price)/p.base_price)::int
       else 0 end as discount_percent
from public.products p join public.categories c on c.id = p.category_id
left join lateral (
  select m.bucket,m.path from public.product_media m where m.product_id = p.id and m.media_type = 'image' and m.is_active
  order by m.sort_order,m.color_code nulls first limit 1
) thumb on true
left join lateral (
  select sum(a.available_quantity)::int as total_available
  from public.get_catalog_availability() a join public.product_variants v on v.id = a.variant_id
  where v.product_id = p.id
) stock on true
left join lateral (
  select round(avg(r.rating),1) as rating_avg,count(*)::int as rating_count
  from public.product_reviews r where r.product_id = p.id and not r.is_hidden
) rv on true
where p.is_active;
grant select on public.v_product_catalog to anon,authenticated;


create or replace function public.get_admin_order(p_order_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = public, pg_temp
as $admin$
declare scope uuid; result jsonb;
begin
  scope := public._admin_branch_scope(null);
  select to_jsonb(o)||jsonb_build_object('branch_name', b.name, 'items',
    (select coalesce(jsonb_agg(jsonb_build_object(
      'id', oi.id, 'product_name', coalesce(oi.product_name_snapshot,p.name), 'sku', coalesce(oi.sku_snapshot,v.sku), 'color', coalesce(oi.color_name_snapshot,v.color_name),
      'size', coalesce(oi.size_snapshot,v.size), 'quantity', oi.quantity, 'unit_price', oi.unit_price
    ) order by oi.id),'[]'::jsonb)
    from public.order_items oi join public.product_variants v on v.id = oi.variant_id
    join public.products p on p.id = oi.product_id where oi.order_id = o.id))
  into result from public.orders o join public.branches b on b.id = o.branch_id
  where o.id = p_order_id and (scope is null or o.branch_id = scope);
  if result is null then
    raise exception 'ORDER_NOT_FOUND: Không tìm thấy đơn hàng' using errcode = 'P0002';
  end if;
  return result;
end;
$admin$;


revoke all on function public._require_catalog_admin(),public.get_admin_product_options(),
  public.get_admin_products(text,boolean,integer,integer),public.get_admin_product(uuid),
  public.admin_save_product(jsonb,jsonb,jsonb,integer),public.catalog_file_referenced(text,text),
  public.snapshot_order_catalog(),public.prevent_catalog_delete() from public,anon,authenticated;
grant execute on function public._require_catalog_admin(),public.get_admin_product_options(),
  public.get_admin_products(text,boolean,integer,integer),public.get_admin_product(uuid),
  public.admin_save_product(jsonb,jsonb,jsonb,integer),public.catalog_file_referenced(text,text) to authenticated;
notify pgrst,'reload schema';
commit;

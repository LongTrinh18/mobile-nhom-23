-- Admin workspace: authenticated, server-derived branch scope.
-- Apply after 01..17, and deploy the updated mobile/AI availability readers together.
begin;

create or replace function public._admin_branch_scope(p_branch_id uuid default null)
returns uuid language plpgsql stable security definer
set search_path = public, pg_temp
as $admin$
declare me public.profiles;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED: Vui lòng đăng nhập' using errcode = '42501';
  end if;
  select * into me from public.profiles where id = auth.uid();
  if me.role = 'admin' then
    if p_branch_id is not null and not exists(select 1 from public.branches where id = p_branch_id) then
      raise exception 'INVALID_BRANCH: Không tìm thấy chi nhánh' using errcode = '22023';
    end if;
    return p_branch_id;
  end if;
  if me.role = 'manager' and me.branch_id is not null
     and exists(select 1 from public.branches where id = me.branch_id and is_active) then
    if p_branch_id is not null and p_branch_id <> me.branch_id then
      raise exception 'FORBIDDEN: Chi nhánh không thuộc phạm vi được phân công' using errcode = '42501';
    end if;
    return me.branch_id;
  end if;
  raise exception 'FORBIDDEN: Tài khoản chưa có quyền quản trị hoặc chi nhánh hợp lệ' using errcode = '42501';
end;
$admin$;

create or replace function public.get_admin_context()
returns jsonb language plpgsql stable security definer
set search_path = public, pg_temp
as $admin$
declare scope uuid;
begin
  scope := public._admin_branch_scope(null);
  return (select jsonb_build_object(
    'user_id', p.id, 'full_name', p.full_name, 'role', p.role, 'branch_id', p.branch_id,
    'branches', (select coalesce(jsonb_agg(jsonb_build_object(
      'id', b.id, 'code', b.code, 'name', b.name, 'is_active', b.is_active
    ) order by b.code), '[]'::jsonb) from public.branches b where scope is null or b.id = scope)
  ) from public.profiles p where p.id = auth.uid());
end;
$admin$;

create or replace function public.get_admin_dashboard(p_branch_id uuid default null)
returns jsonb language plpgsql stable security definer
set search_path = public, pg_temp
as $admin$
declare scope uuid;
begin
  scope := public._admin_branch_scope(p_branch_id);
  return (
    select jsonb_build_object(
      'order_count', count(*),
      'pending_count', count(*) filter(where o.status = 'pending'),
      'completed_count', count(*) filter(where o.status in ('completed','delivered')),
      'completed_value', coalesce(sum(o.total_amount) filter(where o.status in ('completed','delivered')),0),
      'branch_count', (select count(*) from public.branches b where scope is null or b.id = scope),
      'available_units', (select coalesce(sum(i.quantity-i.reserved_quantity),0)
        from public.inventory i where scope is null or i.branch_id = scope)
    ) from public.orders o where scope is null or o.branch_id = scope
  );
end;
$admin$;

create or replace function public.get_admin_orders(
  p_branch_id uuid default null, p_limit integer default 25, p_offset integer default 0,
  p_status text default null, p_search text default null
)
returns jsonb language plpgsql stable security definer
set search_path = public, pg_temp
as $admin$
declare scope uuid;
begin
  scope := public._admin_branch_scope(p_branch_id);
  return (
    with filtered as (
      select o.id, o.order_code, o.branch_id, b.name as branch_name, o.customer_name,
             o.status, o.fulfillment_type, o.total_amount, o.created_at
      from public.orders o join public.branches b on b.id = o.branch_id
      where (scope is null or o.branch_id = scope)
        and (nullif(p_status,'') is null or o.status = p_status)
        and (nullif(btrim(p_search),'') is null or o.order_code ilike '%'||btrim(p_search)||'%')
    ), page as (
      select * from filtered order by created_at desc, id desc
      limit greatest(1,least(coalesce(p_limit,25),100)) offset greatest(coalesce(p_offset,0),0)
    )
    select jsonb_build_object('total', (select count(*) from filtered),
      'items', coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc,id desc) from page),'[]'::jsonb))
  );
end;
$admin$;

create or replace function public.get_admin_order(p_order_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = public, pg_temp
as $admin$
declare scope uuid; result jsonb;
begin
  scope := public._admin_branch_scope(null);
  select to_jsonb(o)||jsonb_build_object('branch_name', b.name, 'items',
    (select coalesce(jsonb_agg(jsonb_build_object(
      'id', oi.id, 'product_name', p.name, 'sku', v.sku, 'color', v.color_name,
      'size', v.size, 'quantity', oi.quantity, 'unit_price', oi.unit_price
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

create or replace function public.get_admin_inventory(
  p_branch_id uuid default null, p_limit integer default 25,
  p_offset integer default 0, p_search text default null
)
returns jsonb language plpgsql stable security definer
set search_path = public, pg_temp
as $admin$
declare scope uuid;
begin
  scope := public._admin_branch_scope(p_branch_id);
  return (
    with filtered as (
      select b.id as branch_id,b.name as branch_name,v.id as variant_id,v.sku,
        p.name as product_name,v.color_name,v.size,
        coalesce(i.quantity,0) as quantity,coalesce(i.reserved_quantity,0) as reserved_quantity,
        coalesce(i.quantity-i.reserved_quantity,0) as available_quantity
      from public.branches b cross join public.product_variants v
      join public.products p on p.id = v.product_id
      left join public.inventory i on i.branch_id = b.id and i.variant_id = v.id
      where (scope is null or b.id = scope)
        and (i.id is not null or (v.is_active and p.is_active))
        and (nullif(btrim(p_search),'') is null or v.sku ilike '%'||btrim(p_search)||'%'
             or p.name ilike '%'||btrim(p_search)||'%')
    ), page as (
      select * from filtered order by branch_id,sku,variant_id
      limit greatest(1,least(coalesce(p_limit,25),100)) offset greatest(coalesce(p_offset,0),0)
    )
    select jsonb_build_object('total',(select count(*) from filtered),
      'items',coalesce((select jsonb_agg(to_jsonb(page) order by branch_id,sku,variant_id) from page),'[]'::jsonb))
  );
end;
$admin$;

-- Physical and reserved stock are private. Public shopping receives availability only.
drop policy if exists "inventory: mọi người xem" on public.inventory;
drop policy if exists "inventory: admin and assigned manager" on public.inventory;
create policy "inventory: admin and assigned manager" on public.inventory
for select to authenticated
using (public.is_admin() or public.is_manager_of(branch_id));
revoke select on public.inventory from anon;
grant select on public.inventory to authenticated;

create or replace function public.get_catalog_availability()
returns table(variant_id uuid, branch_id uuid, available_quantity integer)
language sql stable security definer
set search_path = public, pg_temp
as $availability$
  select i.variant_id,i.branch_id,i.quantity-i.reserved_quantity
  from public.inventory i join public.branches b on b.id = i.branch_id
  join public.product_variants v on v.id = i.variant_id
  join public.products p on p.id = v.product_id
  where b.is_active and v.is_active and p.is_active;
$availability$;
revoke all on function public.get_catalog_availability() from public;
grant execute on function public.get_catalog_availability() to anon,authenticated;

create or replace view public.v_inventory_available with (security_invoker = true) as
select a.branch_id,b.code as branch_code,b.name as branch_name,a.variant_id,v.sku,
  v.product_id,v.color_code,v.color_name,v.size,a.available_quantity
from public.get_catalog_availability() a
join public.branches b on b.id = a.branch_id
join public.product_variants v on v.id = a.variant_id;
grant select on public.v_inventory_available to anon,authenticated;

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
  select m.bucket,m.path from public.product_media m where m.product_id = p.id and m.media_type = 'image'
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

-- Staff identities use branch scope even if their ID also owns a shopping order elsewhere.
drop policy if exists "orders: khách xem đơn của mình, manager xem đơn chi nhánh, admin xem hết" on public.orders;
drop policy if exists "orders: role and branch scope" on public.orders;
create policy "orders: role and branch scope" on public.orders for select to authenticated using (
  public.is_admin() or public.is_manager_of(branch_id)
  or (user_id = auth.uid() and exists(select 1 from public.profiles p where p.id = auth.uid() and p.role = 'customer'))
);
drop policy if exists "order_items: xem chi tiết của đơn mình được xem" on public.order_items;
drop policy if exists "order_items: parent order scope" on public.order_items;
create policy "order_items: parent order scope" on public.order_items for select to authenticated
using (exists(select 1 from public.orders o where o.id = order_id));

create index if not exists orders_admin_branch_created_idx on public.orders(branch_id,created_at desc,id);

revoke all on function public._admin_branch_scope(uuid) from public,anon;
revoke all on function public.get_admin_context() from public,anon;
revoke all on function public.get_admin_dashboard(uuid) from public,anon;
revoke all on function public.get_admin_orders(uuid,integer,integer,text,text) from public,anon;
revoke all on function public.get_admin_order(uuid) from public,anon;
revoke all on function public.get_admin_inventory(uuid,integer,integer,text) from public,anon;
grant execute on function public._admin_branch_scope(uuid) to authenticated;
grant execute on function public.get_admin_context() to authenticated;
grant execute on function public.get_admin_dashboard(uuid) to authenticated;
grant execute on function public.get_admin_orders(uuid,integer,integer,text,text) to authenticated;
grant execute on function public.get_admin_order(uuid) to authenticated;
grant execute on function public.get_admin_inventory(uuid,integer,integer,text) to authenticated;

create or replace function public.update_order_status(
  p_order_id    uuid,
  p_new_status  text,
  p_reason      text default null
)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me          public.profiles;
  v_order       public.orders;
  v_is_owner    boolean;
  v_is_manager  boolean;
  v_allowed     boolean := false;
begin
  select * into v_me from public.profiles where id = auth.uid();
  if v_me.id is null then
    raise exception 'NOT_AUTHENTICATED: Bạn cần đăng nhập';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if v_order.id is null then
    raise exception 'ORDER_NOT_FOUND: Không tìm thấy đơn';
  end if;

  v_is_owner   := v_me.role = 'customer' and v_order.user_id = v_me.id;
  v_is_manager := v_me.role = 'admin'
                  or (v_me.role = 'manager' and v_me.branch_id = v_order.branch_id);

  -- Người không được xem đơn thì coi như đơn không tồn tại
  if not (v_is_owner or v_is_manager) then
    raise exception 'ORDER_NOT_FOUND: Không tìm thấy đơn';
  end if;

  if v_order.fulfillment_type = 'pickup' then
    v_allowed := case
      when v_order.status = 'pending'          and p_new_status = 'confirmed'        then v_is_manager
      when v_order.status = 'pending'          and p_new_status = 'cancelled'        then v_is_owner or v_is_manager
      when v_order.status = 'confirmed'        and p_new_status = 'ready_for_pickup' then v_is_manager
      when v_order.status = 'confirmed'        and p_new_status = 'cancelled'        then v_is_owner or v_is_manager
      when v_order.status = 'ready_for_pickup' and p_new_status = 'completed'        then v_is_manager
      when v_order.status = 'ready_for_pickup' and p_new_status = 'cancelled'        then v_is_manager
      else false
    end;
  else
    v_allowed := case
      when v_order.status = 'pending'   and p_new_status = 'confirmed'       then v_is_manager
      when v_order.status = 'pending'   and p_new_status = 'cancelled'       then v_is_owner or v_is_manager
      when v_order.status = 'confirmed' and p_new_status = 'shipping'        then v_is_manager
      when v_order.status = 'confirmed' and p_new_status = 'cancelled'       then v_is_owner or v_is_manager
      when v_order.status = 'shipping'  and p_new_status = 'delivered'       then v_is_manager
      when v_order.status = 'shipping'  and p_new_status = 'delivery_failed' then v_is_manager
      else false
    end;
  end if;

  if not v_allowed then
    raise exception 'INVALID_TRANSITION: Không thể chuyển đơn từ % sang %',
      v_order.status, p_new_status;
  end if;

  if p_new_status in ('cancelled', 'delivery_failed') and coalesce(trim(p_reason), '') <> '' then
    update public.orders
    set note = concat_ws(' | ', nullif(note, ''),
                         case when p_new_status = 'cancelled' then 'Lý do hủy: '
                              else 'Giao thất bại: ' end || trim(p_reason))
    where id = v_order.id
    returning * into v_order;
  end if;

  return public._apply_order_status(v_order, p_new_status);
end;
$$;

revoke all on function public.update_order_status(uuid,text,text) from public,anon;
grant execute on function public.update_order_status(uuid,text,text) to authenticated;

commit;

-- Staff order processing, immutable audit and optimistic/idempotent transitions.
-- Apply after 20_branch_inventory.sql. Keep the mobile update_order_status signature.
begin;

create table if not exists public.order_status_history (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  branch_id uuid not null references public.branches(id) on delete restrict,
  from_status text,
  to_status text not null,
  actor_id uuid,
  actor_name text not null,
  actor_role text not null check(actor_role in ('admin','manager','customer','system')),
  reason text,
  request_id uuid,
  source text not null check(source in ('created','user','system','baseline')),
  created_at timestamptz not null default clock_timestamp(),
  unique(order_id,request_id)
);
create index if not exists order_status_history_order_time_idx on public.order_status_history(order_id,created_at,id);
alter table public.order_status_history enable row level security;
revoke all on public.order_status_history from public,anon,authenticated;
grant select on public.order_status_history to authenticated;
drop policy if exists order_history_staff_scope on public.order_status_history;
create policy order_history_staff_scope on public.order_status_history for select to authenticated using (
  public.is_admin() or exists(select 1 from public.orders o join public.branches b on b.id=o.branch_id
    where o.id=order_id and public.is_manager_of(o.branch_id) and b.is_active)
);

create or replace function public._staff_order_transitions(p_type text,p_status text)
returns text[] language sql immutable set search_path=public,pg_temp as $workflow$
  select case
    when p_status='pending' and p_type in ('pickup','delivery') then array['confirmed','cancelled']
    when p_type='pickup' and p_status='confirmed' then array['ready_for_pickup','cancelled']
    when p_type='pickup' and p_status='ready_for_pickup' then array['completed','cancelled']
    when p_type='delivery' and p_status='confirmed' then array['shipping','cancelled']
    when p_type='delivery' and p_status='shipping' then array['delivered','delivery_failed']
    else array[]::text[] end;
$workflow$;

create or replace function public._record_order_status_history()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $workflow$
declare actor public.profiles; reason_text text; action_id uuid;
begin
  if tg_op='UPDATE' and new.status is not distinct from old.status then return new; end if;
  select * into actor from public.profiles where id=auth.uid();
  if tg_op='UPDATE' then
    reason_text:=nullif(current_setting('cloud.order_reason',true),'');
    action_id:=nullif(current_setting('cloud.order_request_id',true),'')::uuid;
  end if;
  insert into public.order_status_history(order_id,branch_id,from_status,to_status,
    actor_id,actor_name,actor_role,reason,request_id,source)
  values(new.id,new.branch_id,case when tg_op='UPDATE' then old.status else null end,new.status,
    actor.id,coalesce(nullif(btrim(actor.full_name),''),case actor.role when 'admin' then 'Admin' when 'manager' then 'Nhân viên' when 'customer' then 'Khách hàng' else 'Hệ thống' end),coalesce(actor.role,'system'),
    reason_text,action_id,case when tg_op='INSERT' then 'created' when actor.id is null then 'system' else 'user' end);
  return new;
end;
$workflow$;
drop trigger if exists orders_record_history on public.orders;
create trigger orders_record_history after insert or update of status on public.orders
for each row execute function public._record_order_status_history();

create or replace function public._protect_order_history()
returns trigger language plpgsql set search_path=public,pg_temp as $workflow$
begin
  raise exception 'HISTORY_READ_ONLY: Lịch sử xử lý đơn không được sửa hoặc xóa';
end; $workflow$;
drop trigger if exists order_history_append_only on public.order_status_history;
create trigger order_history_append_only before update or delete on public.order_status_history
for each row execute function public._protect_order_history();

-- A truthful baseline for legacy orders; do not invent transitions that were not recorded.
insert into public.order_status_history(order_id,branch_id,to_status,actor_name,actor_role,source,reason)
select o.id,o.branch_id,o.status,'Hệ thống','system','baseline','Trạng thái ghi nhận khi bắt đầu lưu lịch sử.'
from public.orders o where not exists(select 1 from public.order_status_history h where h.order_id=o.id);

create or replace function public._perform_order_transition(
  p_order public.orders,p_new_status text,p_reason text,p_request_id uuid
) returns public.orders language plpgsql security definer set search_path=public,pg_temp as $workflow$
declare
  me public.profiles; is_owner boolean; is_staff boolean; row_order public.orders:=p_order;
  result public.orders; reason_text text:=nullif(btrim(p_reason),'');
  prior_reason text:=coalesce(current_setting('cloud.order_reason',true),'');
  prior_request text:=coalesce(current_setting('cloud.order_request_id',true),'');
begin
  select * into me from public.profiles where id=auth.uid();
  if me.id is null then raise exception 'NOT_AUTHENTICATED: Bạn cần đăng nhập' using errcode='42501'; end if;
  is_owner:=me.role='customer' and row_order.user_id=me.id;
  is_staff:=me.role='admin' or (me.role='manager' and me.branch_id=row_order.branch_id
    and exists(select 1 from public.branches where id=me.branch_id and is_active));
  if row_order.id is null or not (is_owner or is_staff) then
    raise exception 'ORDER_NOT_FOUND: Không tìm thấy đơn hàng' using errcode='P0002';
  end if;
  if not (coalesce(is_staff and p_new_status=any(public._staff_order_transitions(row_order.fulfillment_type,row_order.status)),false)
    or coalesce(is_owner and row_order.status in ('pending','confirmed') and p_new_status='cancelled',false)) then
    raise exception 'INVALID_TRANSITION: Không thể chuyển đơn từ % sang %',row_order.status,p_new_status;
  end if;
  if length(coalesce(reason_text,''))>1000 then raise exception 'INVALID_REQUEST: Lý do tối đa 1000 ký tự'; end if;
  perform set_config('cloud.order_reason',coalesce(reason_text,''),true);
  perform set_config('cloud.order_request_id',coalesce(p_request_id::text,''),true);
  if p_new_status in ('cancelled','delivery_failed') and reason_text is not null then
    update public.orders set note=concat_ws(' | ',nullif(note,''),
      case when p_new_status='cancelled' then 'Lý do hủy: ' else 'Giao thất bại: ' end||reason_text)
    where id=row_order.id returning * into row_order;
  end if;
  result:=public._apply_order_status(row_order,p_new_status);
  perform set_config('cloud.order_reason',prior_reason,true);
  perform set_config('cloud.order_request_id',prior_request,true);
  return result;
exception when others then
  perform set_config('cloud.order_reason',prior_reason,true);
  perform set_config('cloud.order_request_id',prior_request,true);
  raise;
end;
$workflow$;

create or replace function public.update_order_status(p_order_id uuid,p_new_status text,p_reason text default null)
returns public.orders language plpgsql security definer set search_path=public,pg_temp as $workflow$
declare row_order public.orders;
begin
  select * into row_order from public.orders where id=p_order_id for update;
  return public._perform_order_transition(row_order,p_new_status,p_reason,null);
end;
$workflow$;

drop function if exists public.get_admin_orders(uuid,integer,integer,text,text);
create or replace function public.get_admin_orders(
  p_branch_id uuid default null,p_limit integer default 25,p_offset integer default 0,
  p_status text default null,p_search text default null,p_fulfillment_type text default null
) returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $workflow$
declare scope uuid; search_text text:=lower(btrim(coalesce(p_search,'')));
  status_filter text:=nullif(p_status,''); type_filter text:=nullif(p_fulfillment_type,'');
begin
  scope:=public._admin_branch_scope(p_branch_id);
  if length(search_text)>200 or (type_filter is not null and type_filter not in ('pickup','delivery'))
    or (status_filter is not null and status_filter not in ('pending','confirmed','ready_for_pickup','completed','shipping','delivered','delivery_failed','cancelled','expired')) then
    raise exception 'INVALID_REQUEST: Bộ lọc đơn hàng không hợp lệ';
  end if;
  return (with filtered as (
    select o.id,o.order_code,o.branch_id,b.name as branch_name,b.code as branch_code,o.customer_name,o.customer_phone,
      o.status,o.fulfillment_type,o.total_amount,o.payment_status,o.created_at
    from public.orders o join public.branches b on b.id=o.branch_id
    where (scope is null or o.branch_id=scope) and (status_filter is null or o.status=status_filter)
      and (type_filter is null or o.fulfillment_type=type_filter)
      and (search_text='' or position(search_text in lower(concat_ws(' ',o.order_code,o.customer_name,o.customer_phone)))>0)
  ), page as (
    select * from filtered order by created_at desc,id desc
    limit greatest(1,least(coalesce(p_limit,25),100)) offset greatest(coalesce(p_offset,0),0)
  ) select jsonb_build_object('total',(select count(*) from filtered),
    'items',coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc,id desc) from page),'[]'::jsonb)));
end;
$workflow$;

create or replace function public.get_admin_order(p_order_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = public, pg_temp
as $admin$
declare scope uuid; result jsonb;
begin
  scope := public._admin_branch_scope(null);
  select to_jsonb(o)||jsonb_build_object('branch_name', b.name, 'branch_code', b.code, 'branch_address', b.address, 'branch_phone', b.phone,
    'allowed_transitions', to_jsonb(public._staff_order_transitions(o.fulfillment_type,o.status)),
    'history', (select coalesce(jsonb_agg(jsonb_build_object(
      'id',h.id,'from_status',h.from_status,'to_status',h.to_status,'actor_name',h.actor_name,'actor_role',h.actor_role,
      'reason',h.reason,'source',h.source,'created_at',h.created_at
    ) order by h.created_at,h.id),'[]'::jsonb) from public.order_status_history h where h.order_id=o.id),
    'items',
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


create or replace function public.transition_order(
  p_order_id uuid,p_expected_status text,p_new_status text,p_request_id uuid,p_reason text default null
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $workflow$
declare scope uuid; row_order public.orders; prior public.order_status_history;
  reason_text text:=nullif(btrim(p_reason),'');
begin
  scope:=public._admin_branch_scope(null);
  select * into row_order from public.orders where id=p_order_id and (scope is null or branch_id=scope) for update;
  if row_order.id is null then raise exception 'ORDER_NOT_FOUND: Không tìm thấy đơn hàng' using errcode='P0002'; end if;
  if p_request_id is null or p_expected_status is null or p_new_status is null then
    raise exception 'INVALID_REQUEST: Thiếu thông tin thao tác đơn hàng';
  end if;
  select * into prior from public.order_status_history where order_id=p_order_id and request_id=p_request_id;
  if prior.id is not null then
    if prior.actor_id is distinct from auth.uid() or prior.from_status is distinct from p_expected_status
      or prior.to_status is distinct from p_new_status or prior.reason is distinct from reason_text then
      raise exception 'REQUEST_CONFLICT: Mã thao tác đã dùng cho nội dung khác';
    end if;
    return jsonb_build_object('order',public.get_admin_order(p_order_id),'repeated',true);
  end if;
  if row_order.status is distinct from p_expected_status then
    raise exception 'ORDER_CONFLICT: Đơn hàng đã đổi trạng thái. Tải lại trước khi xử lý';
  end if;
  if p_new_status in ('cancelled','delivery_failed') and length(coalesce(reason_text,''))<3 then
    raise exception 'INVALID_REQUEST: Nhập lý do hủy hoặc giao thất bại từ 3 đến 1000 ký tự';
  end if;
  perform public._perform_order_transition(row_order,p_new_status,reason_text,p_request_id);
  return jsonb_build_object('order',public.get_admin_order(p_order_id),'repeated',false);
end;
$workflow$;

revoke all on function public._staff_order_transitions(text,text),public._record_order_status_history(),
  public._protect_order_history(),public._perform_order_transition(public.orders,text,text,uuid),
  public.update_order_status(uuid,text,text),public.get_admin_orders(uuid,integer,integer,text,text,text),
  public.get_admin_order(uuid),public.transition_order(uuid,text,text,uuid,text) from public,anon,authenticated;
grant execute on function public.update_order_status(uuid,text,text),public.get_admin_orders(uuid,integer,integer,text,text,text),
  public.get_admin_order(uuid),public.transition_order(uuid,text,text,uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;

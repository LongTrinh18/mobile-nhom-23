-- Issue stock and signed adjustments. Apply after 22_stock_receipts.sql.
begin;
create sequence if not exists public.stock_operation_code_seq start 1001;
create table if not exists public.stock_operations (
  id uuid primary key default gen_random_uuid(),
  operation_code text not null unique default ('PK-'||nextval('public.stock_operation_code_seq')),
  branch_id uuid not null references public.branches(id) on delete restrict,
  kind text not null check(kind in ('issue','adjustment')),
  status text not null default 'draft' check(status in ('draft','confirmed')),
  reason text not null check(length(btrim(reason)) between 3 and 1000),
  request_id uuid not null unique,
  request_payload jsonb not null,
  created_by uuid not null, created_by_name text not null,
  created_by_role text not null check(created_by_role in ('admin','manager')),
  created_at timestamptz not null default clock_timestamp(),
  confirmed_by uuid, confirmed_by_name text, confirmed_by_role text check(confirmed_by_role in ('admin','manager')), confirmed_at timestamptz,
  check((status='draft' and confirmed_by is null and confirmed_by_name is null and confirmed_by_role is null and confirmed_at is null)
    or (status='confirmed' and confirmed_by is not null and confirmed_by_name is not null and confirmed_by_role is not null and confirmed_at is not null))
);
create index if not exists stock_operations_branch_time_idx on public.stock_operations(branch_id,created_at desc,id);
create table if not exists public.stock_operation_items (
  id uuid primary key default gen_random_uuid(),
  operation_id uuid not null references public.stock_operations(id) on delete restrict,
  variant_id uuid not null references public.product_variants(id) on delete restrict,
  product_name text not null,sku text not null,color_name text not null,size text not null,
  delta integer not null check(delta<>0 and delta>=-2147483647),
  unique(operation_id,variant_id)
);
create table if not exists public.stock_operation_effects (
  operation_id uuid not null,
  variant_id uuid not null,
  quantity_before int not null check(quantity_before>=0),
  quantity_after int not null check(quantity_after>=0),
  reserved_quantity int not null check(reserved_quantity>=0 and reserved_quantity<=quantity_after),
  delta int not null check(delta<>0 and quantity_after::bigint=quantity_before::bigint+delta),
  primary key(operation_id,variant_id),
  foreign key(operation_id,variant_id) references public.stock_operation_items(operation_id,variant_id) on delete restrict
);
alter table public.stock_operations enable row level security;
alter table public.stock_operation_items enable row level security;
alter table public.stock_operation_effects enable row level security;
revoke all on public.stock_operations,public.stock_operation_items,public.stock_operation_effects from public,anon,authenticated;
revoke all on sequence public.stock_operation_code_seq from public,anon,authenticated;
grant select on public.stock_operations,public.stock_operation_items,public.stock_operation_effects to authenticated;
drop policy if exists stock_operations_staff_scope on public.stock_operations;
create policy stock_operations_staff_scope on public.stock_operations for select to authenticated using(
  public.is_admin() or (public.is_manager_of(branch_id) and exists(select 1 from public.branches b where b.id=branch_id and b.is_active))
);
drop policy if exists stock_operation_items_staff_scope on public.stock_operation_items;
create policy stock_operation_items_staff_scope on public.stock_operation_items for select to authenticated using(
  exists(select 1 from public.stock_operations d where d.id=operation_id)
);
drop policy if exists stock_operation_effects_staff_scope on public.stock_operation_effects;
create policy stock_operation_effects_staff_scope on public.stock_operation_effects for select to authenticated using(
  exists(select 1 from public.stock_operations d where d.id=operation_id)
);

create or replace function public._protect_stock_operation()
returns trigger language plpgsql set search_path=public,pg_temp as $stock$
begin
  if tg_op='UPDATE' and tg_table_name='stock_operations' then
    if old.status='draft' and new.status='confirmed'
      and (to_jsonb(old)-array['status','confirmed_by','confirmed_by_name','confirmed_by_role','confirmed_at'])
        =(to_jsonb(new)-array['status','confirmed_by','confirmed_by_name','confirmed_by_role','confirmed_at']) then return new; end if;
  end if;
  raise exception 'STOCK_DOCUMENT_READ_ONLY: Phiếu và lịch sử kho không được sửa hoặc xóa';
end; $stock$;
drop trigger if exists stock_operations_immutable on public.stock_operations;
create trigger stock_operations_immutable before update or delete on public.stock_operations for each row execute function public._protect_stock_operation();
drop trigger if exists stock_operation_items_immutable on public.stock_operation_items;
create trigger stock_operation_items_immutable before update or delete on public.stock_operation_items for each row execute function public._protect_stock_operation();
drop trigger if exists stock_operation_effects_immutable on public.stock_operation_effects;
create trigger stock_operation_effects_immutable before update or delete on public.stock_operation_effects for each row execute function public._protect_stock_operation();

create or replace function public._normalize_stock_changes(p_kind text,p_items jsonb)
returns jsonb language plpgsql immutable set search_path=public,pg_temp as $stock$
declare item jsonb; variant uuid; change numeric; result jsonb:='[]'::jsonb; seen uuid[]:=array[]::uuid[];
begin
  if p_kind is null or p_kind not in ('issue','adjustment') or p_items is null or jsonb_typeof(p_items)<>'array' then raise exception 'INVALID_STOCK_DOCUMENT: Loại phiếu hoặc danh sách SKU không hợp lệ'; end if;
  if jsonb_array_length(p_items) not between 1 and 100 then raise exception 'INVALID_STOCK_DOCUMENT: Phiếu cần từ 1 đến 100 SKU'; end if;
  for item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(item)<>'object' or jsonb_typeof(item->'variant_id') is distinct from 'string' or jsonb_typeof(item->'delta') is distinct from 'number' then
      raise exception 'INVALID_STOCK_DOCUMENT: SKU và số lượng không hợp lệ'; end if;
    begin variant:=(item->>'variant_id')::uuid;
    exception when invalid_text_representation then raise exception 'INVALID_STOCK_DOCUMENT: SKU không hợp lệ'; end;
    change:=(item->>'delta')::numeric;
    if change=0 or abs(change)>2147483647 or trunc(change)<>change or (p_kind='issue' and change>0) then
      raise exception 'INVALID_STOCK_DOCUMENT: Phiếu xuất chỉ giảm tồn; điều chỉnh phải tăng hoặc giảm số nguyên khác 0, tối đa 2.147.483.647';
    end if;
    if variant=any(seen) then raise exception 'INVALID_STOCK_DOCUMENT: SKU không được trùng trong phiếu'; end if;
    seen:=array_append(seen,variant);
    result:=result||jsonb_build_array(jsonb_build_object('variant_id',variant,'delta',change::int));
  end loop;
  return (select jsonb_agg(value order by value->>'variant_id') from jsonb_array_elements(result));
end; $stock$;

create or replace function public.get_stock_operation(p_operation_id uuid)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $stock$
declare scope uuid; result jsonb;
begin
  scope:=public._admin_branch_scope(null);
  select (to_jsonb(d)-array['request_id','request_payload'])||jsonb_build_object('branch_name',b.name,'branch_code',b.code,
    'items',(select coalesce(jsonb_agg(to_jsonb(i)||jsonb_build_object(
      'quantity_before',e.quantity_before,'quantity_after',e.quantity_after,'reserved_at_confirmation',e.reserved_quantity
    ) order by i.sku,i.variant_id),'[]'::jsonb) from public.stock_operation_items i
      left join public.stock_operation_effects e on e.operation_id=i.operation_id and e.variant_id=i.variant_id where i.operation_id=d.id))
  into result from public.stock_operations d join public.branches b on b.id=d.branch_id
  where d.id=p_operation_id and (scope is null or d.branch_id=scope);
  if result is null then raise exception 'STOCK_DOCUMENT_NOT_FOUND: Không tìm thấy phiếu kho' using errcode='P0002'; end if;
  return result;
end; $stock$;

create or replace function public.create_stock_operation(p_branch_id uuid,p_kind text,p_items jsonb,p_request_id uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $stock$
declare scope uuid; me public.profiles; normalized jsonb; payload jsonb; prior public.stock_operations; document_id uuid; line record;
  reason_text text:=btrim(p_reason);
begin
  scope:=public._admin_branch_scope(p_branch_id);
  if p_branch_id is null or p_request_id is null or reason_text is null or length(reason_text) not between 3 and 1000 then
    raise exception 'INVALID_STOCK_DOCUMENT: Chọn chi nhánh và nhập lý do từ 3 đến 1000 ký tự'; end if;
  perform id from public.branches where id=p_branch_id and is_active for share;
  if not found then raise exception 'INVALID_STOCK_DOCUMENT: Chi nhánh không còn hoạt động'; end if;
  normalized:=public._normalize_stock_changes(p_kind,p_items);
  payload:=jsonb_build_object('branch_id',p_branch_id,'kind',p_kind,'items',normalized,'reason',reason_text);
  select * into me from public.profiles where id=auth.uid();
  select * into prior from public.stock_operations where request_id=p_request_id;
  if prior.id is not null then
    if prior.created_by is distinct from me.id or prior.request_payload is distinct from payload then raise exception 'STOCK_DOCUMENT_REQUEST_CONFLICT: Mã thao tác đã dùng cho phiếu khác'; end if;
    return jsonb_build_object('document',public.get_stock_operation(prior.id),'repeated',true);
  end if;
  for line in select * from jsonb_to_recordset(normalized) as x(variant_id uuid,delta int) order by variant_id loop
    perform v.id from public.product_variants v join public.products p on p.id=v.product_id where v.id=line.variant_id for share of v,p;
    if not found then raise exception 'INVALID_STOCK_DOCUMENT: SKU không tồn tại'; end if;
  end loop;
  insert into public.stock_operations(branch_id,kind,reason,request_id,request_payload,created_by,created_by_name,created_by_role)
    values(p_branch_id,p_kind,reason_text,p_request_id,payload,me.id,
      coalesce(nullif(btrim(me.full_name),''),case when me.role='admin' then 'Admin' else 'Nhân viên' end),me.role)
    on conflict(request_id) do nothing returning id into document_id;
  if document_id is null then
    select * into prior from public.stock_operations where request_id=p_request_id;
    if prior.created_by is distinct from me.id or prior.request_payload is distinct from payload then raise exception 'STOCK_DOCUMENT_REQUEST_CONFLICT: Mã thao tác đã dùng cho phiếu khác'; end if;
    return jsonb_build_object('document',public.get_stock_operation(prior.id),'repeated',true);
  end if;
  insert into public.stock_operation_items(operation_id,variant_id,delta,product_name,sku,color_name,size)
    select document_id,x.variant_id,x.delta,p.name,v.sku,v.color_name,v.size from jsonb_to_recordset(normalized) as x(variant_id uuid,delta int)
      join public.product_variants v on v.id=x.variant_id join public.products p on p.id=v.product_id;
  return jsonb_build_object('document',public.get_stock_operation(document_id),'repeated',false);
end; $stock$;

create or replace function public.confirm_stock_operation(p_operation_id uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $stock$
declare scope uuid; d public.stock_operations; me public.profiles; line record; current_stock public.inventory; after_quantity bigint;
begin
  scope:=public._admin_branch_scope(null);
  select * into d from public.stock_operations where id=p_operation_id and (scope is null or branch_id=scope) for update;
  if d.id is null then raise exception 'STOCK_DOCUMENT_NOT_FOUND: Không tìm thấy phiếu kho' using errcode='P0002'; end if;
  if d.status='confirmed' then return jsonb_build_object('document',public.get_stock_operation(d.id),'repeated',true); end if;
  perform id from public.branches where id=d.branch_id and is_active for share;
  if not found then raise exception 'INVALID_STOCK_DOCUMENT: Chi nhánh không còn hoạt động'; end if;
  if not exists(select 1 from public.stock_operation_items where operation_id=d.id) then raise exception 'INVALID_STOCK_DOCUMENT: Phiếu chưa có SKU'; end if;
  -- Lock inventory in deterministic SKU order, sharing locks with order reservation/shipping.
  for line in select * from public.stock_operation_items where operation_id=d.id order by variant_id loop
    if line.delta=0 or (d.kind='issue' and line.delta>0) then raise exception 'INVALID_STOCK_DOCUMENT: Số lượng phiếu không hợp lệ'; end if;
    insert into public.inventory(branch_id,variant_id,quantity) values(d.branch_id,line.variant_id,0) on conflict(branch_id,variant_id) do nothing;
    select * into current_stock from public.inventory where branch_id=d.branch_id and variant_id=line.variant_id for update;
    after_quantity:=current_stock.quantity::bigint+line.delta;
    if after_quantity<current_stock.reserved_quantity or after_quantity<0 then
      raise exception 'INSUFFICIENT_FREE_STOCK: SKU % chỉ được giảm tối đa % (tồn %, đang giữ %). Tải lại tồn và đối chiếu phiếu.',
        line.sku,greatest(current_stock.quantity-current_stock.reserved_quantity,0),current_stock.quantity,current_stock.reserved_quantity;
    end if;
    if after_quantity>2147483647 then raise exception 'INVALID_STOCK_DOCUMENT: Tồn sau điều chỉnh vượt giới hạn lưu trữ'; end if;
    update public.inventory set quantity=after_quantity::int where branch_id=d.branch_id and variant_id=line.variant_id;
    insert into public.stock_operation_effects(operation_id,variant_id,quantity_before,quantity_after,reserved_quantity,delta)
      values(d.id,line.variant_id,current_stock.quantity,after_quantity::int,current_stock.reserved_quantity,line.delta);
  end loop;
  select * into me from public.profiles where id=auth.uid();
  update public.stock_operations set status='confirmed',confirmed_by=me.id,
    confirmed_by_name=coalesce(nullif(btrim(me.full_name),''),case when me.role='admin' then 'Admin' else 'Nhân viên' end),
    confirmed_by_role=me.role,confirmed_at=clock_timestamp() where id=d.id;
  return jsonb_build_object('document',public.get_stock_operation(d.id),'repeated',false);
end; $stock$;

create or replace function public.get_stock_operations(
  p_branch_id uuid default null,p_limit int default 25,p_offset int default 0,p_search text default null,p_status text default null,p_kind text default null
) returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $stock$
declare scope uuid; search_text text:=lower(btrim(coalesce(p_search,'')));
begin
  scope:=public._admin_branch_scope(p_branch_id);
  if length(search_text)>200 or (p_status is not null and p_status not in ('draft','confirmed')) or (p_kind is not null and p_kind not in ('issue','adjustment')) then raise exception 'INVALID_STOCK_DOCUMENT: Bộ lọc không hợp lệ'; end if;
  return (with filtered as (
    select d.id,d.operation_code,d.branch_id,b.code branch_code,b.name branch_name,d.kind,d.status,d.reason,
      d.created_by_name,d.created_by_role,d.created_at,d.confirmed_by_name,d.confirmed_by_role,d.confirmed_at,
      (select count(*) from public.stock_operation_items i where i.operation_id=d.id) item_count,
      (select coalesce(sum(delta),0) from public.stock_operation_items i where i.operation_id=d.id) total_delta
    from public.stock_operations d join public.branches b on b.id=d.branch_id
    where (scope is null or d.branch_id=scope) and (p_status is null or d.status=p_status) and (p_kind is null or d.kind=p_kind)
      and (search_text='' or position(search_text in lower(concat_ws(' ',d.operation_code,d.reason,d.created_by_name)))>0
        or exists(select 1 from public.stock_operation_items i where i.operation_id=d.id and position(search_text in lower(i.sku))>0))
  ), page as (select * from filtered order by created_at desc,id desc limit greatest(1,least(coalesce(p_limit,25),100)) offset greatest(coalesce(p_offset,0),0))
  select jsonb_build_object('total',(select count(*) from filtered),'items',coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc,id desc) from page),'[]'::jsonb)));
end; $stock$;

create or replace function public.search_stock_operation_skus(p_branch_id uuid,p_search text default null)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $stock$
declare scope uuid; search_text text:=lower(btrim(coalesce(p_search,'')));
begin
  scope:=public._admin_branch_scope(p_branch_id);
  if p_branch_id is null or length(search_text)>200 or not exists(select 1 from public.branches where id=p_branch_id and is_active) then raise exception 'INVALID_STOCK_DOCUMENT: Chọn chi nhánh hoạt động'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.sku,x.variant_id),'[]'::jsonb) from (
    select v.id variant_id,v.sku,p.name product_name,v.color_name,v.size,(p.is_active and v.is_active) sales_enabled,
      coalesce(i.quantity,0) quantity,coalesce(i.reserved_quantity,0) reserved_quantity,
      greatest(coalesce(i.quantity-i.reserved_quantity,0),0) available_to_issue
    from public.product_variants v join public.products p on p.id=v.product_id
    left join public.inventory i on i.variant_id=v.id and i.branch_id=p_branch_id
    where search_text='' or position(search_text in lower(concat_ws(' ',v.sku,p.name,p.code,v.color_name,v.size)))>0
    order by v.sku,v.id limit 30
  ) x);
end; $stock$;
revoke all on function public._protect_stock_operation(),public._normalize_stock_changes(text,jsonb),
 public.get_stock_operation(uuid),public.create_stock_operation(uuid,text,jsonb,uuid,text),public.confirm_stock_operation(uuid),
 public.get_stock_operations(uuid,int,int,text,text,text),public.search_stock_operation_skus(uuid,text) from public,anon,authenticated;
grant execute on function public.get_stock_operation(uuid),public.create_stock_operation(uuid,text,jsonb,uuid,text),public.confirm_stock_operation(uuid),
 public.get_stock_operations(uuid,int,int,text,text,text),public.search_stock_operation_skus(uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;

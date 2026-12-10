-- Draft receiving documents and atomic, idempotent confirmation. Apply after migration 21.
begin;

create sequence if not exists public.stock_receipt_code_seq start 1001;
create table if not exists public.stock_receipts (
  id uuid primary key default gen_random_uuid(),
  receipt_code text not null unique default ('PN-'||nextval('public.stock_receipt_code_seq')),
  branch_id uuid not null references public.branches(id) on delete restrict,
  status text not null default 'draft' check(status in ('draft','confirmed')),
  note text,
  request_id uuid not null unique,
  request_payload jsonb not null,
  created_by uuid not null,
  created_by_name text not null,
  created_by_role text not null check(created_by_role in ('admin','manager')),
  created_at timestamptz not null default clock_timestamp(),
  confirmed_by uuid,
  confirmed_by_name text,
  confirmed_by_role text check(confirmed_by_role in ('admin','manager')),
  confirmed_at timestamptz,
  check((status='draft' and confirmed_by is null and confirmed_by_name is null and confirmed_by_role is null and confirmed_at is null)
    or (status='confirmed' and confirmed_by is not null and confirmed_by_name is not null and confirmed_by_role is not null and confirmed_at is not null))
);
create index if not exists stock_receipts_branch_time_idx on public.stock_receipts(branch_id,created_at desc,id);
create table if not exists public.stock_receipt_items (
  id uuid primary key default gen_random_uuid(),
  receipt_id uuid not null references public.stock_receipts(id) on delete restrict,
  variant_id uuid not null references public.product_variants(id) on delete restrict,
  product_name text not null,
  sku text not null,
  color_name text not null,
  size text not null,
  quantity integer not null check(quantity>0),
  unique(receipt_id,variant_id)
);
alter table public.stock_receipts enable row level security;
alter table public.stock_receipt_items enable row level security;
revoke all on public.stock_receipts,public.stock_receipt_items from public,anon,authenticated;
revoke all on sequence public.stock_receipt_code_seq from public,anon,authenticated;
grant select on public.stock_receipts,public.stock_receipt_items to authenticated;

drop policy if exists stock_receipts_staff_scope on public.stock_receipts;
create policy stock_receipts_staff_scope on public.stock_receipts for select to authenticated using(
  public.is_admin() or (public.is_manager_of(branch_id) and exists(select 1 from public.branches b where b.id=branch_id and b.is_active))
);
drop policy if exists stock_receipt_items_staff_scope on public.stock_receipt_items;
create policy stock_receipt_items_staff_scope on public.stock_receipt_items for select to authenticated using(
  exists(select 1 from public.stock_receipts r where r.id=receipt_id)
);

create or replace function public._protect_stock_receipt()
returns trigger language plpgsql set search_path=public,pg_temp as $receipt$
begin
  if tg_op='UPDATE' and tg_table_name='stock_receipts' then
    if old.status='draft' and new.status='confirmed'
      and (to_jsonb(old)-array['status','confirmed_by','confirmed_by_name','confirmed_by_role','confirmed_at'])
        =(to_jsonb(new)-array['status','confirmed_by','confirmed_by_name','confirmed_by_role','confirmed_at']) then
      return new;
    end if;
  end if;
  raise exception 'RECEIPT_READ_ONLY: Phiếu nhập đã lập không được sửa hoặc xóa';
end; $receipt$;
drop trigger if exists stock_receipts_immutable on public.stock_receipts;
create trigger stock_receipts_immutable before update or delete on public.stock_receipts for each row execute function public._protect_stock_receipt();
drop trigger if exists stock_receipt_items_immutable on public.stock_receipt_items;
create trigger stock_receipt_items_immutable before update or delete on public.stock_receipt_items for each row execute function public._protect_stock_receipt();

create or replace function public._normalize_receipt_items(p_items jsonb)
returns jsonb language plpgsql immutable set search_path=public,pg_temp as $receipt$
declare item jsonb; variant uuid; qty numeric; result jsonb:='[]'::jsonb; seen uuid[]:=array[]::uuid[];
begin
  if p_items is null or jsonb_typeof(p_items)<>'array' then raise exception 'INVALID_RECEIPT: Danh sách SKU không hợp lệ'; end if;
  if jsonb_array_length(p_items) not between 1 and 100 then raise exception 'INVALID_RECEIPT: Phiếu cần từ 1 đến 100 SKU'; end if;
  for item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(item)<>'object' or jsonb_typeof(item->'variant_id') is distinct from 'string'
      or jsonb_typeof(item->'quantity') is distinct from 'number' then
      raise exception 'INVALID_RECEIPT: SKU và số lượng không hợp lệ';
    end if;
    begin variant:=(item->>'variant_id')::uuid;
    exception when invalid_text_representation then raise exception 'INVALID_RECEIPT: SKU không hợp lệ'; end;
    qty:=(item->>'quantity')::numeric;
    if qty<1 or qty>2147483647 or trunc(qty)<>qty then raise exception 'INVALID_QUANTITY: Số lượng phải là số nguyên dương trong phạm vi cho phép'; end if;
    if variant=any(seen) then raise exception 'INVALID_RECEIPT: SKU không được trùng trong một phiếu'; end if;
    seen:=array_append(seen,variant);
    result:=result||jsonb_build_array(jsonb_build_object('variant_id',variant,'quantity',qty::integer));
  end loop;
  return (select jsonb_agg(value order by value->>'variant_id') from jsonb_array_elements(result));
end; $receipt$;

create or replace function public.get_stock_receipt(p_receipt_id uuid)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $receipt$
declare scope uuid; result jsonb;
begin
  scope:=public._admin_branch_scope(null);
  select (to_jsonb(r)-array['request_payload','request_id'])||jsonb_build_object(
    'branch_name',b.name,'branch_code',b.code,
    'items',(select coalesce(jsonb_agg(to_jsonb(i) order by i.sku,i.variant_id),'[]'::jsonb) from public.stock_receipt_items i where i.receipt_id=r.id))
  into result from public.stock_receipts r join public.branches b on b.id=r.branch_id
  where r.id=p_receipt_id and (scope is null or r.branch_id=scope);
  if result is null then raise exception 'RECEIPT_NOT_FOUND: Không tìm thấy phiếu nhập' using errcode='P0002'; end if;
  return result;
end; $receipt$;

create or replace function public.create_stock_receipt(
  p_branch_id uuid,p_items jsonb,p_request_id uuid,p_note text default null
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $receipt$
declare scope uuid; me public.profiles; normalized jsonb; payload jsonb; prior public.stock_receipts;
  receipt_id uuid; line record; note_text text:=nullif(btrim(p_note),'');
begin
  scope:=public._admin_branch_scope(p_branch_id);
  if p_branch_id is null or p_request_id is null or length(coalesce(note_text,''))>1000 then
    raise exception 'INVALID_RECEIPT: Chọn chi nhánh, SKU và nhập ghi chú tối đa 1000 ký tự';
  end if;
  if not exists(select 1 from public.branches where id=p_branch_id and is_active) then
    raise exception 'INVALID_RECEIPT: Chi nhánh không còn hoạt động';
  end if;
  normalized:=public._normalize_receipt_items(p_items);
  payload:=jsonb_build_object('branch_id',p_branch_id,'items',normalized,'note',note_text);
  select * into me from public.profiles where id=auth.uid();
  select * into prior from public.stock_receipts where request_id=p_request_id;
  if prior.id is not null then
    if prior.created_by is distinct from me.id or prior.request_payload is distinct from payload then
      raise exception 'RECEIPT_REQUEST_CONFLICT: Mã lập phiếu đã được dùng cho nội dung hoặc người thao tác khác';
    end if;
    return jsonb_build_object('receipt',public.get_stock_receipt(prior.id),'repeated',true);
  end if;
  for line in select * from jsonb_to_recordset(normalized) as x(variant_id uuid,quantity int) order by variant_id loop
    perform v.id from public.product_variants v join public.products p on p.id=v.product_id
      where v.id=line.variant_id and v.is_active and p.is_active for share of v,p;
    if not found then raise exception 'INVALID_RECEIPT: SKU không tồn tại hoặc đã ngừng kinh doanh'; end if;
  end loop;
  insert into public.stock_receipts(branch_id,request_id,request_payload,note,created_by,created_by_name,created_by_role)
    values(p_branch_id,p_request_id,payload,note_text,me.id,coalesce(nullif(btrim(me.full_name),''),'Nhân viên'),me.role)
    on conflict(request_id) do nothing returning id into receipt_id;
  if receipt_id is null then
    select * into prior from public.stock_receipts where request_id=p_request_id;
    if prior.created_by is distinct from me.id or prior.request_payload is distinct from payload then
      raise exception 'RECEIPT_REQUEST_CONFLICT: Mã lập phiếu đã được dùng cho nội dung hoặc người thao tác khác';
    end if;
    return jsonb_build_object('receipt',public.get_stock_receipt(prior.id),'repeated',true);
  end if;
  insert into public.stock_receipt_items(receipt_id,variant_id,quantity,product_name,sku,color_name,size)
    select receipt_id,x.variant_id,x.quantity,p.name,v.sku,v.color_name,v.size
    from jsonb_to_recordset(normalized) as x(variant_id uuid,quantity int)
    join public.product_variants v on v.id=x.variant_id join public.products p on p.id=v.product_id;
  return jsonb_build_object('receipt',public.get_stock_receipt(receipt_id),'repeated',false);
end; $receipt$;

create or replace function public.confirm_stock_receipt(p_receipt_id uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $receipt$
declare scope uuid; r public.stock_receipts; me public.profiles; line record;
begin
  scope:=public._admin_branch_scope(null);
  select * into r from public.stock_receipts where id=p_receipt_id and (scope is null or branch_id=scope) for update;
  if r.id is null then raise exception 'RECEIPT_NOT_FOUND: Không tìm thấy phiếu nhập' using errcode='P0002'; end if;
  -- The receipt row itself is the idempotency key, independent of device/operator.
  if r.status='confirmed' then return jsonb_build_object('receipt',public.get_stock_receipt(r.id),'repeated',true); end if;
  perform id from public.branches where id=r.branch_id and is_active for share;
  if not found then raise exception 'INVALID_RECEIPT: Chi nhánh không còn hoạt động'; end if;
  if not exists(select 1 from public.stock_receipt_items where receipt_id=r.id) then raise exception 'INVALID_RECEIPT: Phiếu chưa có SKU'; end if;
  for line in select * from public.stock_receipt_items where receipt_id=r.id order by variant_id loop
    perform v.id from public.product_variants v join public.products p on p.id=v.product_id
      where v.id=line.variant_id and v.is_active and p.is_active for share of v,p;
    if not found then raise exception 'INVALID_RECEIPT: SKU không còn kinh doanh. Kiểm tra lại phiếu'; end if;
    insert into public.inventory(branch_id,variant_id,quantity) values(r.branch_id,line.variant_id,line.quantity)
      on conflict(branch_id,variant_id) do update set quantity=public.inventory.quantity+excluded.quantity;
  end loop;
  select * into me from public.profiles where id=auth.uid();
  update public.stock_receipts set status='confirmed',confirmed_by=me.id,
    confirmed_by_name=coalesce(nullif(btrim(me.full_name),''),'Nhân viên'),confirmed_by_role=me.role,confirmed_at=clock_timestamp()
    where id=r.id;
  return jsonb_build_object('receipt',public.get_stock_receipt(r.id),'repeated',false);
end; $receipt$;

create or replace function public.get_stock_receipts(
  p_branch_id uuid default null,p_limit int default 25,p_offset int default 0,p_search text default null,p_status text default null
) returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $receipt$
declare scope uuid; search_text text:=lower(btrim(coalesce(p_search,'')));
begin
  scope:=public._admin_branch_scope(p_branch_id);
  if length(search_text)>200 or (p_status is not null and p_status not in ('draft','confirmed')) then raise exception 'INVALID_RECEIPT: Bộ lọc phiếu không hợp lệ'; end if;
  return (with filtered as (
    select r.id,r.receipt_code,r.branch_id,b.name branch_name,b.code branch_code,r.status,r.note,
      r.created_by_name,r.created_by_role,r.created_at,r.confirmed_by_name,r.confirmed_by_role,r.confirmed_at,
      (select count(*) from public.stock_receipt_items i where i.receipt_id=r.id) item_count,
      (select coalesce(sum(quantity),0) from public.stock_receipt_items i where i.receipt_id=r.id) total_quantity
    from public.stock_receipts r join public.branches b on b.id=r.branch_id
    where (scope is null or r.branch_id=scope) and (p_status is null or r.status=p_status)
      and (search_text='' or position(search_text in lower(concat_ws(' ',r.receipt_code,r.note,r.created_by_name)))>0
        or exists(select 1 from public.stock_receipt_items i where i.receipt_id=r.id and position(search_text in lower(i.sku))>0))
  ), page as (
    select * from filtered order by created_at desc,id desc limit greatest(1,least(coalesce(p_limit,25),100)) offset greatest(coalesce(p_offset,0),0)
  ) select jsonb_build_object('total',(select count(*) from filtered),
    'items',coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc,id desc) from page),'[]'::jsonb)));
end; $receipt$;

create or replace function public.search_receiving_skus(p_branch_id uuid,p_search text default null)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $receipt$
declare scope uuid; search_text text:=lower(btrim(coalesce(p_search,'')));
begin
  scope:=public._admin_branch_scope(p_branch_id);
  if p_branch_id is null or length(search_text)>200 or not exists(select 1 from public.branches where id=p_branch_id and is_active) then raise exception 'INVALID_RECEIPT: Chọn chi nhánh hoạt động trước khi tìm SKU'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.sku,x.variant_id),'[]'::jsonb) from (
    select v.id variant_id,v.sku,p.name product_name,v.color_name,v.size
    from public.product_variants v join public.products p on p.id=v.product_id where v.is_active and p.is_active
      and (search_text='' or position(search_text in lower(concat_ws(' ',v.sku,p.name,p.code,v.color_name,v.size)))>0)
    order by v.sku,v.id limit 30
  ) x);
end; $receipt$;

-- Old clients cannot add unaudited stock outside the two-step receipt workflow.
create or replace function public.restock(p_branch_id uuid,p_variant_id uuid,p_quantity int)
returns public.inventory language plpgsql security definer set search_path=public,pg_temp as $receipt$
begin
  perform public._admin_branch_scope(p_branch_id);
  raise exception 'RECEIPT_REQUIRED: Lập và xác nhận phiếu nhập để cộng tồn kho';
end; $receipt$;

revoke all on function public._protect_stock_receipt(),public._normalize_receipt_items(jsonb),
  public.get_stock_receipt(uuid),public.create_stock_receipt(uuid,jsonb,uuid,text),public.confirm_stock_receipt(uuid),
  public.get_stock_receipts(uuid,int,int,text,text),public.search_receiving_skus(uuid,text),public.restock(uuid,uuid,int)
  from public,anon,authenticated;
grant execute on function public.get_stock_receipt(uuid),public.create_stock_receipt(uuid,jsonb,uuid,text),public.confirm_stock_receipt(uuid),
  public.get_stock_receipts(uuid,int,int,text,text),public.search_receiving_skus(uuid,text),public.restock(uuid,uuid,int) to authenticated;
notify pgrst,'reload schema';
commit;

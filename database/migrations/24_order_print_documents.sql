-- Read-only sales slips and payment receipts; no electronic invoice integration.
-- Apply after 23_stock_operations.sql. Order labels/prices use migration 19 snapshots.
begin;
create or replace function public.get_order_print_document(p_order_id uuid,p_document_type text default 'sale')
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $print$
declare d jsonb; item_count int; item_subtotal bigint; lines jsonb;
begin
  -- Scope must be checked before returning document validation/payment information.
  d:=public.get_admin_order(p_order_id);
  if p_document_type is null or p_document_type not in ('sale','receipt') then
    raise exception 'INVALID_ORDER_DOCUMENT: Chọn phiếu bán hàng hoặc biên nhận thanh toán';
  end if;
  if p_document_type='receipt' and (
    d->>'payment_status'<>'paid' or d->>'status' not in ('completed','delivered')
  ) then raise exception 'RECEIPT_NOT_PAYABLE: Chỉ in biên nhận khi đơn hoàn tất và đã thanh toán'; end if;
  select count(*),coalesce(sum((x->>'quantity')::bigint*(x->>'unit_price')::bigint),0),
    coalesce(jsonb_agg(x||jsonb_build_object('line_total',(x->>'quantity')::bigint*(x->>'unit_price')::bigint) order by x->>'id'),'[]'::jsonb)
  into item_count,item_subtotal,lines from jsonb_array_elements(d->'items') x;
  if item_count=0 or item_subtotal<>(d->>'subtotal_amount')::bigint
    or (d->>'subtotal_amount')::bigint-(d->>'discount_amount')::bigint+(d->>'shipping_fee')::bigint<>(d->>'total_amount')::bigint
    or exists(select 1 from jsonb_array_elements(d->'items') x where (x->>'quantity')::bigint<1 or (x->>'unit_price')::bigint<0) then
    raise exception 'ORDER_DOCUMENT_INCONSISTENT: Chi tiết và tổng tiền đơn chưa khớp. Kiểm tra dữ liệu đơn trước khi in';
  end if;
  return jsonb_build_object(
    'document_type',p_document_type,
    'document_code',(case when p_document_type='receipt' then 'BN-' else 'PBH-' end)||(d->>'order_code'),
    'generated_at',statement_timestamp(),'currency','VND',
    'order_id',d->'id','order_code',d->'order_code','created_at',d->'created_at','completed_at',d->'completed_at',
    'status',d->'status','branch_code',d->'branch_code','branch_name',d->'branch_name',
    'branch_address',d->'branch_address','branch_phone',d->'branch_phone',
    'customer_name',d->'customer_name','customer_phone',d->'customer_phone',
    'fulfillment_type',d->'fulfillment_type','delivery_address',d->'delivery_address','pickup_deadline',d->'pickup_deadline',
    'payment_method',d->'payment_method','payment_status',d->'payment_status',
    'subtotal_amount',d->'subtotal_amount','discount_amount',d->'discount_amount',
    'shipping_fee',d->'shipping_fee','total_amount',d->'total_amount','voucher_code',d->'voucher_code','items',lines
  );
end; $print$;
revoke all on function public.get_order_print_document(uuid,text) from public,anon,authenticated;
grant execute on function public.get_order_print_document(uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;

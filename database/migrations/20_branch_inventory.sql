-- Branch inventory workspace. Apply after 19_admin_products.sql.
-- Preserve four-argument callers; replace the old signature to avoid ambiguous PostgREST overloads.
begin;

drop function if exists public.get_admin_inventory(uuid,integer,integer,text);
create or replace function public.get_admin_inventory(
  p_branch_id uuid default null,p_limit integer default 25,p_offset integer default 0,p_search text default null,
  p_stock_filter text default 'all',p_sale_filter text default 'all'
) returns jsonb language plpgsql stable security definer
set search_path=public,pg_temp as $inventory$
declare
  scope uuid;
  stock_filter text:=coalesce(nullif(p_stock_filter,''),'all');
  sale_filter text:=coalesce(nullif(p_sale_filter,''),'all');
  search_text text:=lower(btrim(coalesce(p_search,'')));
begin
  -- Always resolve the caller's actual role/branch before returning counts or rows.
  scope:=public._admin_branch_scope(p_branch_id);
  if stock_filter not in ('all','available','unavailable','reserved','not_stocked')
    or sale_filter not in ('all','selling','stopped') or length(search_text)>200 then
    raise exception 'INVALID_REQUEST: Bộ lọc tồn kho không hợp lệ';
  end if;
  return (
    with base as (
      select b.id as branch_id,b.code as branch_code,b.name as branch_name,b.is_active as branch_is_active,
        v.id as variant_id,v.sku,p.id as product_id,p.code as product_code,p.name as product_name,
        p.is_active as product_is_active,v.is_active as variant_is_active,v.color_code,v.color_name,v.size,
        coalesce(i.quantity,0) as quantity,coalesce(i.reserved_quantity,0) as reserved_quantity,
        coalesce(i.quantity-i.reserved_quantity,0) as available_quantity,
        b.is_active and p.is_active and v.is_active as sales_enabled,
        case when b.is_active and p.is_active and v.is_active then coalesce(i.quantity-i.reserved_quantity,0)
          else 0 end as sellable_quantity,
        i.id is not null as has_inventory,i.updated_at as inventory_updated_at
      from public.branches b cross join public.product_variants v
      join public.products p on p.id=v.product_id
      left join public.inventory i on i.branch_id=b.id and i.variant_id=v.id
      where (scope is null or b.id=scope)
        -- Retain physical records for stopped products/branches; new active SKUs start at zero.
        and (i.id is not null or (b.is_active and p.is_active and v.is_active))
        and (search_text='' or position(search_text in lower(concat_ws(' ',p.code,p.name,v.sku,v.color_name,v.size)))>0)
    ), filtered as (
      select * from base where
        (sale_filter='all' or (sale_filter='selling' and sales_enabled) or (sale_filter='stopped' and not sales_enabled))
        and (stock_filter='all'
          or (stock_filter='available' and sellable_quantity>0)
          or (stock_filter='unavailable' and sellable_quantity=0)
          or (stock_filter='reserved' and reserved_quantity>0)
          or (stock_filter='not_stocked' and not has_inventory))
    ), page as (
      select * from filtered order by branch_code,sku,variant_id
        limit greatest(1,least(coalesce(p_limit,25),100)) offset greatest(coalesce(p_offset,0),0)
    )
    select jsonb_build_object(
      'total',(select count(*) from filtered),
      'items',coalesce((select jsonb_agg(to_jsonb(page) order by branch_code,sku,variant_id) from page),'[]'::jsonb),
      'totals',(select jsonb_build_object(
        'quantity',coalesce(sum(quantity),0),'reserved_quantity',coalesce(sum(reserved_quantity),0),
        'sellable_quantity',coalesce(sum(sellable_quantity),0)) from filtered),
      'generated_at',statement_timestamp()
    )
  );
end;
$inventory$;
revoke all on function public.get_admin_inventory(uuid,integer,integer,text,text,text) from public,anon;
grant execute on function public.get_admin_inventory(uuid,integer,integer,text,text,text) to authenticated;
notify pgrst,'reload schema';
commit;

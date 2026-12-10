-- Atomic replacement for the offline Apriori trainer. Never callable by the app.
begin;

create or replace function public.replace_association_rules(p_rules jsonb)
returns integer
language plpgsql
security invoker
set search_path = public, pg_temp
as $apriori$
declare
  r record;
  inserted integer;
begin
  if jsonb_typeof(p_rules) is distinct from 'array' then
    raise exception 'Rules must be a JSON array' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rules) > 10000 then
    raise exception 'At most 10000 rules per batch' using errcode = '22023';
  end if;

  -- Validate before replacing. Any later insert error also rolls back the delete.
  for r in
    select * from jsonb_to_recordset(p_rules) as rule(
      antecedent_ids uuid[], consequent_ids uuid[], support numeric, confidence numeric, lift numeric
    )
  loop
    if r.antecedent_ids is null or cardinality(r.antecedent_ids) not between 1 and 3
       or r.consequent_ids is null or cardinality(r.consequent_ids) <> 1
       or r.antecedent_ids && r.consequent_ids
       or r.support is null or not (r.support > 0 and r.support <= 1)
       or r.confidence is null or not (r.confidence > 0 and r.confidence <= 1)
       or r.lift is null or not (r.lift > 1 and r.lift < 'Infinity'::numeric) then
      raise exception 'Invalid association rule' using errcode = '22023';
    end if;
    if (select count(*) from public.products where is_active and id = any(r.antecedent_ids)) <> cardinality(r.antecedent_ids)
       or (select count(*) from public.products where is_active and id = any(r.consequent_ids)) <> cardinality(r.consequent_ids) then
      raise exception 'Rule contains duplicate, unknown or inactive products' using errcode = '22023';
    end if;
  end loop;

  lock table public.association_rules in exclusive mode;
  delete from public.association_rules;
  insert into public.association_rules(antecedent_ids, consequent_ids, support, confidence, lift)
    select antecedent_ids, consequent_ids, support, confidence, lift
    from jsonb_to_recordset(p_rules) as rule(
      antecedent_ids uuid[], consequent_ids uuid[], support numeric, confidence numeric, lift numeric
    );
  get diagnostics inserted = row_count;
  return inserted;
end;
$apriori$;

revoke all on function public.replace_association_rules(jsonb) from public, anon, authenticated;
grant execute on function public.replace_association_rules(jsonb) to service_role;

commit;

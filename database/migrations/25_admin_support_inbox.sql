-- Reuse existing support conversations/messages in the admin workspace.
-- Apply after 24_order_print_documents.sql. Preserve B's shared general inbox.
begin;
create or replace function public.can_staff_support(p_branch_id uuid)
returns boolean language sql stable security definer set search_path=public,pg_temp as $support$
  select exists(select 1 from public.profiles p where p.id=auth.uid() and
    (p.role='admin' or (p.role='manager' and p.branch_id is not null
      and exists(select 1 from public.branches b where b.id=p.branch_id and b.is_active)
      and (p_branch_id is null or p.branch_id=p_branch_id))));
$support$;
create or replace function public.can_read_support_conversation(p_conversation_id uuid)
returns boolean language sql stable security definer set search_path=public,pg_temp as $support$
  select exists(select 1 from public.support_conversations c
    join public.profiles me on me.id=auth.uid() left join public.orders o on o.id=c.order_id
    where c.id=p_conversation_id and (
      (me.role='customer' and c.customer_id=me.id)
      or (me.role in ('admin','manager')
        and (c.order_id is null or o.id is not null)
        and public.can_staff_support(case when c.order_id is not null then o.branch_id else c.branch_id end))
    ));
$support$;
drop policy if exists "support_conversations: khách và nhân viên phụ trách" on public.support_conversations;
create policy "support_conversations: khách và nhân viên phụ trách" on public.support_conversations
for select to authenticated using(public.can_read_support_conversation(id));
drop policy if exists "support_messages: theo cuộc trò chuyện" on public.support_messages;
create policy "support_messages: theo cuộc trò chuyện" on public.support_messages
for select to authenticated using(public.can_read_support_conversation(conversation_id));
revoke all on public.support_conversations,public.support_messages from public,anon,authenticated;
grant select on public.support_conversations,public.support_messages to authenticated;

alter table public.support_messages add column if not exists client_request_id uuid;
create unique index if not exists support_messages_client_request_idx
  on public.support_messages(sender_id,client_request_id) where client_request_id is not null;
create or replace function public.open_support_conversation(p_order_id uuid default null)
returns public.support_conversations
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user   uuid := auth.uid();
  v_name   text;
  v_branch uuid;
  v_row    public.support_conversations;
begin
  if v_user is null then
    raise exception 'NOT_AUTHENTICATED: Vui lòng đăng nhập';
  end if;
  select full_name into v_name from public.profiles where id = v_user and role='customer';
  if v_name is null then
    raise exception 'FORBIDDEN: Tài khoản chưa có hồ sơ';
  end if;
  if p_order_id is not null then
    select o.branch_id into v_branch from public.orders o where o.id = p_order_id and o.user_id = v_user;
    if not found then
      raise exception 'ORDER_NOT_FOUND: Không tìm thấy đơn hàng';
    end if;
  end if;

  select * into v_row from public.support_conversations
  where customer_id = v_user and status = 'open'
  for update;

  if found then
    -- A customer changing to an order at another branch must not move private history.
    if p_order_id is not null and v_row.order_id is distinct from p_order_id
      and (v_row.order_id is not null or v_row.branch_id is not null)
      and v_branch is distinct from coalesce((select branch_id from public.orders where id=v_row.order_id),v_row.branch_id) then
      update public.support_conversations set status='closed',staff_unread=0 where id=v_row.id;
      -- Continue to create a new conversation, retaining the previous branch's history.
    else
      if p_order_id is not null and v_row.order_id is distinct from p_order_id then
        update public.support_conversations set order_id=p_order_id,branch_id=v_branch
          where id=v_row.id returning * into v_row;
      end if;
      return v_row;
    end if;
  end if;

  insert into public.support_conversations (customer_id, customer_name, branch_id, order_id)
  values (v_user, v_name, v_branch, p_order_id)
  returning * into v_row;
  return v_row;
end;
$$;
create or replace function public.send_support_message(
  p_conversation_id  uuid,
  p_body             text,
  p_product_id       uuid default null,
  p_order_id         uuid default null
)
returns public.support_messages
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user   uuid := auth.uid();
  v_conv   public.support_conversations;
  v_me     public.profiles;
  v_role   text;
  v_name   text;
  v_body   text := btrim(coalesce(p_body, ''));
  v_msg    public.support_messages;
begin
  if v_user is null then
    raise exception 'NOT_AUTHENTICATED: Vui lòng đăng nhập';
  end if;
  if char_length(v_body) = 0 or char_length(v_body) > 2000 then
    raise exception 'INVALID_REQUEST: Tin nhắn phải từ 1 đến 2000 ký tự';
  end if;

  select * into v_conv from public.support_conversations where id = p_conversation_id for update;
  select * into v_me from public.profiles where id = v_user;
  if not found or v_conv.id is null then
    raise exception 'CONVERSATION_NOT_FOUND: Không tìm thấy cuộc trò chuyện';
  end if;

  if v_me.role='customer' and v_conv.customer_id = v_user then
    v_role := 'customer';
    v_name := v_me.full_name;
  elsif v_me.role in ('admin','manager') and public.can_read_support_conversation(v_conv.id) then
    v_role := 'staff';
    v_name := v_me.full_name || coalesce(' · ' || (select b.name from public.branches b where b.id = v_me.branch_id),
                                         case when v_me.role = 'admin' then ' · Cửa hàng' else '' end);
  else
    raise exception 'CONVERSATION_NOT_FOUND: Không tìm thấy cuộc trò chuyện';
  end if;

  if v_conv.status <> 'open' then
    raise exception 'CONVERSATION_CLOSED: Cuộc trò chuyện đã kết thúc';
  end if;
  if p_order_id is not null and not exists (
       select 1 from public.orders o where o.id = p_order_id and o.user_id = v_conv.customer_id and (v_role='customer' or public.can_staff_support(o.branch_id))) then
    raise exception 'ORDER_NOT_FOUND: Không tìm thấy đơn hàng';
  end if;
  if p_product_id is not null and not exists (select 1 from public.products p where p.id = p_product_id) then
    raise exception 'VARIANT_NOT_FOUND: Sản phẩm không tồn tại';
  end if;

  insert into public.support_messages (conversation_id, sender_id, sender_role, sender_name, body, product_id, order_id)
  values (v_conv.id, v_user, v_role, v_name, v_body, p_product_id, p_order_id)
  returning * into v_msg;

  update public.support_conversations
  set last_message_at      = v_msg.created_at,
      last_message_preview = left(v_body, 140),
      last_sender_role     = v_role,
      -- AI đang trả lời: tin của khách không làm phiền nhân viên
      staff_unread         = case when v_role = 'customer' and handled_by = 'staff' then staff_unread + 1
                                  when v_role = 'customer' then staff_unread else 0 end,
      customer_unread      = case when v_role = 'staff' then customer_unread + 1 else 0 end,
      assigned_staff_id    = case when v_role = 'staff' then coalesce(assigned_staff_id, v_user) else assigned_staff_id end,
      handled_by           = case when v_role = 'staff' then 'staff' else handled_by end,
      handoff_at           = case when v_role = 'staff' and handled_by = 'ai' then now() else handoff_at end,
      handoff_reason       = case when v_role = 'staff' and handled_by = 'ai' then 'staff_took_over' else handoff_reason end
  where id = v_conv.id;

  if v_role = 'staff' then
    insert into public.notifications (user_id, kind, support_conversation_id, title, body)
    values (v_conv.customer_id, 'support_message', v_conv.id,
            'Cửa hàng đã trả lời bạn', v_name || ': ' || left(v_body, 120));
  end if;
  return v_msg;
end;
$$;
create or replace function public.mark_support_read(p_conversation_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_conv public.support_conversations;
begin
  select * into v_conv from public.support_conversations where id = p_conversation_id;
  if v_conv.id is null then
    raise exception 'CONVERSATION_NOT_FOUND: Không tìm thấy cuộc trò chuyện';
  end if;
  if exists(select 1 from public.profiles me where me.id=auth.uid() and me.role='customer') and v_conv.customer_id = auth.uid() then
    update public.support_conversations set customer_unread = 0 where id = v_conv.id and customer_unread <> 0;
    update public.notifications set read_at = now()
    where user_id = auth.uid() and support_conversation_id = v_conv.id and read_at is null;
  elsif public.can_read_support_conversation(v_conv.id) then
    update public.support_conversations set staff_unread = 0 where id = v_conv.id and staff_unread <> 0;
  else
    raise exception 'CONVERSATION_NOT_FOUND: Không tìm thấy cuộc trò chuyện';
  end if;
end;
$$;
create or replace function public.close_support_conversation(p_conversation_id uuid)
returns public.support_conversations
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_conv public.support_conversations;
begin
  select * into v_conv from public.support_conversations where id = p_conversation_id for update;
  if v_conv.id is null or not public.can_read_support_conversation(v_conv.id) then
    raise exception 'CONVERSATION_NOT_FOUND: Không tìm thấy cuộc trò chuyện';
  end if;
  update public.support_conversations
  set status = 'closed', staff_unread = 0
  where id = v_conv.id
  returning * into v_conv;
  return v_conv;
end;
$$;
create or replace function public.resume_ai_assistant(p_conversation_id uuid)
returns public.support_conversations
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_conv public.support_conversations;
  v_text text := 'Trợ lý AI đã quay lại. Bạn cứ hỏi tiếp nhé! Cần người thật thì bấm "Gặp nhân viên".';
begin
  select * into v_conv from public.support_conversations where id = p_conversation_id for update;
  if v_conv.id is null or not public.can_read_support_conversation(v_conv.id) then
    raise exception 'CONVERSATION_NOT_FOUND: Không tìm thấy cuộc trò chuyện';
  end if;
  if v_conv.status <> 'open' then
    raise exception 'CONVERSATION_CLOSED: Cuộc trò chuyện đã kết thúc';
  end if;
  if v_conv.handled_by = 'ai' then
    return v_conv;   -- đang là AI rồi, không báo lại
  end if;

  insert into public.support_messages (conversation_id, sender_id, sender_role, sender_name, body)
  values (v_conv.id, null, 'assistant', 'Trợ lý AI', v_text);

  update public.support_conversations
  set handled_by           = 'ai',
      handoff_reason       = null,
      handoff_at           = null,
      staff_unread         = 0,
      last_message_at      = now(),
      last_message_preview = left(v_text, 140),
      last_sender_role     = 'assistant'
  where id = v_conv.id
  returning * into v_conv;
  return v_conv;
end;
$$;
create or replace function public.handoff_to_staff(p_conversation_id uuid, p_reason text default 'customer_request')
returns public.support_conversations
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_conv   public.support_conversations;
  v_reason text := left(coalesce(nullif(btrim(p_reason), ''), 'customer_request'), 200);
  v_text   text;
begin
  select * into v_conv from public.support_conversations where id = p_conversation_id for update;
  -- service_role (Edge Function) không có auth.uid(); khách chỉ chuyển cuộc của mình
  if v_conv.id is null or (auth.uid() is not null and (v_conv.customer_id is distinct from auth.uid() or not exists(select 1 from public.profiles me where me.id=auth.uid() and me.role='customer')))
     or (auth.uid() is null and coalesce(auth.role(), '') <> 'service_role') then
    raise exception 'CONVERSATION_NOT_FOUND: Không tìm thấy cuộc trò chuyện';
  end if;
  if v_conv.status <> 'open' then
    raise exception 'CONVERSATION_CLOSED: Cuộc trò chuyện đã kết thúc';
  end if;
  if v_conv.handled_by = 'staff' then
    return v_conv;   -- đã có nhân viên, không báo lại
  end if;

  v_text := case v_reason
    when 'ai_busy'  then 'Trợ lý đang bận một chút, mình đã chuyển cuộc trò chuyện cho nhân viên cửa hàng. Bạn chờ chút nhé!'
    when 'ai_error' then 'Trợ lý chưa trả lời được, mình đã chuyển cho nhân viên cửa hàng. Bạn chờ chút nhé!'
    when 'rate_limited' then 'Bạn đã hỏi khá nhiều trong giờ qua, mình chuyển cho nhân viên cửa hàng hỗ trợ tiếp nhé!'
    else 'Mình đã chuyển cuộc trò chuyện cho nhân viên cửa hàng. Nhân viên sẽ trả lời bạn trong giờ mở cửa.'
  end;

  insert into public.support_messages (conversation_id, sender_id, sender_role, sender_name, body)
  values (v_conv.id, null, 'assistant', 'Trợ lý AI', v_text);

  update public.support_conversations
  set handled_by           = 'staff',
      handoff_reason       = v_reason,
      handoff_at           = now(),
      staff_unread         = greatest(staff_unread, 1),   -- hiện "Chờ trả lời" trong hộp thư nhân viên
      last_message_at      = now(),
      last_message_preview = left(v_text, 140),
      last_sender_role     = 'assistant'
  where id = v_conv.id
  returning * into v_conv;
  return v_conv;
end;
$$;

create or replace function public.get_admin_support_inbox(
  p_branch_id uuid default null,p_scope text default 'all',p_status text default 'open',
  p_handler text default null,p_search text default null,p_limit int default 25,p_offset int default 0
) returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $support$
declare scope uuid; search_text text:=lower(btrim(coalesce(p_search,'')));
begin
  scope:=public._admin_branch_scope(p_branch_id);
  if p_scope is null or p_scope not in ('all','branch','general') or p_status is null or p_status not in ('open','closed')
    or (p_handler is not null and p_handler not in ('ai','staff','unread')) or length(search_text)>200 then
    raise exception 'INVALID_REQUEST: Bộ lọc hộp thư không hợp lệ'; end if;
  return (with accessible as (
    select c.*,case when c.order_id is not null then o.branch_id else c.branch_id end as effective_branch_id,o.order_code
    from public.support_conversations c left join public.orders o on o.id=c.order_id
    where public.can_read_support_conversation(c.id)
  ), filtered as (
    select (to_jsonb(a)-'effective_branch_id')||jsonb_build_object('branch_id',a.effective_branch_id,
      'branch_name',b.name,'branch_code',b.code) as data,a.last_message_at,a.id,a.staff_unread
    from accessible a left join public.branches b on b.id=a.effective_branch_id
    where a.status=p_status
      and (p_scope<>'general' or (a.effective_branch_id is null and a.order_id is null))
      and (p_scope<>'branch' or a.effective_branch_id is not null)
      and (a.effective_branch_id is null or scope is null or a.effective_branch_id=scope)
      and (p_handler is null or a.handled_by=p_handler or (p_handler='unread' and a.staff_unread>0))
      and (search_text='' or position(search_text in lower(concat_ws(' ',a.customer_name,a.order_code,a.last_message_preview)))>0)
  ), page as (
    select * from filtered order by last_message_at desc,id desc
    limit greatest(1,least(coalesce(p_limit,25),100)) offset greatest(coalesce(p_offset,0),0)
  ) select jsonb_build_object('total',(select count(*) from filtered),'unread_messages',(select coalesce(sum(staff_unread),0) from filtered),
    'items',coalesce((select jsonb_agg(data order by last_message_at desc,id desc) from page),'[]'::jsonb)));
end; $support$;

create or replace function public.get_admin_support_thread(
  p_conversation_id uuid,p_before_at timestamptz default null,p_before_id uuid default null,p_limit int default 50
) returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $support$
declare conversation jsonb; limit_size int:=greatest(1,least(coalesce(p_limit,50),100));
begin
  perform public._admin_branch_scope(null);
  if not public.can_read_support_conversation(p_conversation_id) then
    raise exception 'CONVERSATION_NOT_FOUND: Không tìm thấy hội thoại trong phạm vi của bạn' using errcode='P0002'; end if;
  if (p_before_at is null)<>(p_before_id is null) then raise exception 'INVALID_REQUEST: Mốc tải tin nhắn không hợp lệ'; end if;
  select to_jsonb(c)||jsonb_build_object('branch_id',b.id,'branch_name',b.name,'branch_code',b.code,'order_code',o.order_code)
    into conversation from public.support_conversations c left join public.orders o on o.id=c.order_id
    left join public.branches b on b.id=case when c.order_id is not null then o.branch_id else c.branch_id end where c.id=p_conversation_id;
  return (with eligible as (
    select * from public.support_messages m where m.conversation_id=p_conversation_id
      and (p_before_at is null or (m.created_at,m.id)<(p_before_at,p_before_id))
  ), page as (select * from eligible order by created_at desc,id desc limit limit_size)
  select jsonb_build_object('conversation',conversation,'messages',coalesce((select jsonb_agg(to_jsonb(page) order by created_at,id) from page),'[]'::jsonb),
    'has_more',(select count(*)>limit_size from eligible)));
end; $support$;

create or replace function public.send_admin_support_message(p_conversation_id uuid,p_body text,p_request_id uuid)
returns public.support_messages language plpgsql security definer set search_path=public,pg_temp as $support$
declare c public.support_conversations; prior public.support_messages; saved public.support_messages; text_body text:=btrim(coalesce(p_body,''));
begin
  perform public._admin_branch_scope(null);
  select * into c from public.support_conversations where id=p_conversation_id for update;
  if c.id is null or not public.can_read_support_conversation(c.id) then
    raise exception 'CONVERSATION_NOT_FOUND: Không tìm thấy hội thoại trong phạm vi của bạn' using errcode='P0002'; end if;
  if p_request_id is null or length(text_body) not between 1 and 2000 then raise exception 'INVALID_REQUEST: Tin nhắn cần từ 1 đến 2000 ký tự'; end if;
  select * into prior from public.support_messages where sender_id=auth.uid() and client_request_id=p_request_id;
  if prior.id is not null then
    if prior.conversation_id is distinct from p_conversation_id or prior.body is distinct from text_body then
      raise exception 'SUPPORT_REQUEST_CONFLICT: Mã gửi tin đã dùng cho nội dung khác'; end if;
    return prior;
  end if;
  begin
    saved:=public.send_support_message(p_conversation_id,text_body);
    update public.support_messages set client_request_id=p_request_id where id=saved.id returning * into saved;
  exception when unique_violation then
    select * into prior from public.support_messages where sender_id=auth.uid() and client_request_id=p_request_id;
    if prior.id is null or prior.conversation_id is distinct from p_conversation_id or prior.body is distinct from text_body then
      raise exception 'SUPPORT_REQUEST_CONFLICT: Mã gửi tin đã dùng cho nội dung khác'; end if;
    return prior;
  end;
  return saved;
end; $support$;
create index if not exists support_messages_page_idx on public.support_messages(conversation_id,created_at desc,id desc);
revoke all on function public.can_staff_support(uuid),public.can_read_support_conversation(uuid),
 public.get_admin_support_inbox(uuid,text,text,text,text,int,int),public.get_admin_support_thread(uuid,timestamptz,uuid,int),
 public.send_admin_support_message(uuid,text,uuid),
 public.open_support_conversation(uuid),public.send_support_message(uuid,text,uuid,uuid),
 public.mark_support_read(uuid),public.close_support_conversation(uuid),public.resume_ai_assistant(uuid),public.handoff_to_staff(uuid,text)
 from public,anon,authenticated;
grant execute on function public.can_staff_support(uuid),public.can_read_support_conversation(uuid),
 public.get_admin_support_inbox(uuid,text,text,text,text,int,int),public.get_admin_support_thread(uuid,timestamptz,uuid,int),
 public.send_admin_support_message(uuid,text,uuid),
 public.open_support_conversation(uuid),public.send_support_message(uuid,text,uuid,uuid),
 public.mark_support_read(uuid),public.close_support_conversation(uuid),public.resume_ai_assistant(uuid),public.handoff_to_staff(uuid,text)
 to authenticated;
grant execute on function public.handoff_to_staff(uuid,text) to service_role;
notify pgrst,'reload schema';
commit;

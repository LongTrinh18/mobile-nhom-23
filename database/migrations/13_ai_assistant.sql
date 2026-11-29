-- =====================================================================
-- 13_ai_assistant.sql — Trợ lý AI trả lời trước trong "Chat với cửa hàng"
-- Chạy SAU 01 → 12 (đúng thứ tự tên file), trong Supabase SQL Editor.
-- Cả file là một transaction: lỗi ở đâu thì không có gì thay đổi.
-- Chạy lại nhiều lần vẫn an toàn (if not exists / create or replace).
--
--  1. Tin nhắn có thêm vai 'assistant' (trợ lý AI).
--  2. support_conversations.handled_by: 'ai' (mặc định) | 'staff'.
--     - Khi 'ai': tin của khách KHÔNG làm tăng staff_unread (nhân viên không bị làm phiền).
--     - Chuyển sang 'staff' khi: khách bấm "Gặp nhân viên", AI tự chuyển,
--       AI lỗi / quá giới hạn, hoặc nhân viên nhắn vào (tiếp quản).
--  3. handoff_to_staff(): chuyển cho nhân viên + tin báo cho khách.
--  4. post_assistant_message(): CHỈ Edge Function (service_role) gọi được.
--  5. ai_usage: log token / lỗi mỗi lượt AI — để đếm giới hạn và xem chi phí.
--  Thay send_support_message của file 11 (giữ nguyên chữ ký).
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1. Cột và ràng buộc
-- ---------------------------------------------------------------------
alter table public.support_messages drop constraint if exists support_messages_sender_role_check;
alter table public.support_messages add constraint support_messages_sender_role_check
  check (sender_role in ('customer', 'staff', 'assistant'));

alter table public.support_conversations
  add column if not exists handled_by     text not null default 'ai',
  add column if not exists handoff_reason text,
  add column if not exists handoff_at     timestamptz;
alter table public.support_conversations drop constraint if exists support_conversations_handled_by_check;
alter table public.support_conversations add constraint support_conversations_handled_by_check
  check (handled_by in ('ai', 'staff'));
alter table public.support_conversations drop constraint if exists support_conversations_last_sender_role_check;
alter table public.support_conversations add constraint support_conversations_last_sender_role_check
  check (last_sender_role in ('customer', 'staff', 'assistant'));

-- Cuộc trò chuyện đã có nhân viên nhắn trước file này: coi như nhân viên đang xử lý
update public.support_conversations c
set handled_by = 'staff'
where handled_by = 'ai'
  and exists (select 1 from public.support_messages m where m.conversation_id = c.id and m.sender_role = 'staff');

create table if not exists public.ai_usage (
  id               uuid primary key default gen_random_uuid(),
  conversation_id  uuid references public.support_conversations(id) on delete set null,
  user_id          uuid references public.profiles(id) on delete set null,
  provider         text not null,                 -- 'gemini', 'claude', …
  model            text not null,
  input_tokens     int  not null default 0,
  output_tokens    int  not null default 0,
  tool_calls       int  not null default 0,
  latency_ms       int,
  outcome          text not null default 'answered' check (outcome in ('answered', 'handoff', 'error', 'rate_limited')),
  error            text,
  created_at       timestamptz not null default now()
);
create index if not exists ai_usage_user_created_idx on public.ai_usage(user_id, created_at desc);

alter table public.ai_usage enable row level security;
drop policy if exists "ai_usage: admin xem" on public.ai_usage;
create policy "ai_usage: admin xem" on public.ai_usage for select to authenticated using (public.is_admin());
revoke all on public.ai_usage from anon;
revoke insert, update, delete on public.ai_usage from authenticated;
grant select on public.ai_usage to authenticated;
grant all on public.ai_usage to service_role;


-- ---------------------------------------------------------------------
-- 2. send_support_message (thay file 11): khi AI đang xử lý, không báo nhân viên;
--    nhân viên nhắn vào = tiếp quản.
-- ---------------------------------------------------------------------
create or replace function public.send_support_message(
  p_conversation_id  uuid,
  p_body             text,
  p_product_id       uuid default null,
  p_order_id         uuid default null
)
returns public.support_messages
language plpgsql
security definer
set search_path = public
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

  if v_conv.customer_id = v_user then
    v_role := 'customer';
    v_name := v_me.full_name;
  elsif public.can_staff_support(v_conv.branch_id) then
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
       select 1 from public.orders o where o.id = p_order_id and o.user_id = v_conv.customer_id) then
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


-- ---------------------------------------------------------------------
-- 3. Tin của trợ lý AI — chỉ Edge Function (service_role) gọi
-- ---------------------------------------------------------------------
create or replace function public.post_assistant_message(
  p_conversation_id  uuid,
  p_body             text,
  p_product_id       uuid default null
)
returns public.support_messages
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conv public.support_conversations;
  v_body text := left(btrim(coalesce(p_body, '')), 2000);
  v_msg  public.support_messages;
begin
  if char_length(v_body) = 0 then
    raise exception 'INVALID_REQUEST: Tin nhắn trống';
  end if;
  select * into v_conv from public.support_conversations where id = p_conversation_id for update;
  if v_conv.id is null then
    raise exception 'CONVERSATION_NOT_FOUND: Không tìm thấy cuộc trò chuyện';
  end if;
  if v_conv.status <> 'open' then
    raise exception 'CONVERSATION_CLOSED: Cuộc trò chuyện đã kết thúc';
  end if;
  if p_product_id is not null and not exists (select 1 from public.products p where p.id = p_product_id and p.is_active) then
    p_product_id := null;   -- AI chỉ gợi ý được sản phẩm đang bán
  end if;

  insert into public.support_messages (conversation_id, sender_id, sender_role, sender_name, body, product_id)
  values (v_conv.id, null, 'assistant', 'Trợ lý AI', v_body, p_product_id)
  returning * into v_msg;

  update public.support_conversations
  set last_message_at      = v_msg.created_at,
      last_message_preview = left(v_body, 140),
      last_sender_role     = 'assistant',
      customer_unread      = customer_unread + 1
  where id = v_conv.id;
  return v_msg;
end;
$$;


-- ---------------------------------------------------------------------
-- 4. Chuyển cho nhân viên — khách (nút "Gặp nhân viên") hoặc Edge Function
-- ---------------------------------------------------------------------
create or replace function public.handoff_to_staff(p_conversation_id uuid, p_reason text default 'customer_request')
returns public.support_conversations
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conv   public.support_conversations;
  v_reason text := left(coalesce(nullif(btrim(p_reason), ''), 'customer_request'), 200);
  v_text   text;
begin
  select * into v_conv from public.support_conversations where id = p_conversation_id for update;
  -- service_role (Edge Function) không có auth.uid(); khách chỉ chuyển cuộc của mình
  if v_conv.id is null or (auth.uid() is not null and v_conv.customer_id is distinct from auth.uid())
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

-- Cuộc mới luôn bắt đầu với trợ lý AI (open_support_conversation của file 11 dùng mặc định 'ai').

revoke execute on function public.post_assistant_message(uuid, text, uuid) from public, anon, authenticated;
grant  execute on function public.post_assistant_message(uuid, text, uuid) to service_role;
revoke execute on function public.handoff_to_staff(uuid, text) from public, anon;
grant  execute on function public.handoff_to_staff(uuid, text) to authenticated, service_role;

commit;

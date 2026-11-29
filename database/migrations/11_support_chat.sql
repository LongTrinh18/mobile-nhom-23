-- =====================================================================
-- 11_support_chat.sql — Chat giữa khách và nhân viên cửa hàng
-- Chạy SAU 01 → 10 (đúng thứ tự tên file), trong Supabase SQL Editor.
-- Cả file là một transaction: lỗi ở đâu thì không có gì thay đổi.
-- Chạy lại nhiều lần vẫn an toàn (if not exists / create or replace).
--
-- Ai thấy cuộc trò chuyện nào:
--   Khách   : cuộc trò chuyện của mình (mỗi lúc chỉ 1 cuộc đang mở).
--   Manager : cuộc chung (branch_id null) + cuộc gắn chi nhánh của mình
--             (mở từ một đơn hàng của chi nhánh đó).
--   Admin   : tất cả.
-- Không ai ghi thẳng vào bảng: mở / gửi / đã đọc / đóng đều qua hàm.
-- Nhân viên trả lời → khách nhận 1 thông báo (bảng notifications, file 10).
-- Bật Realtime cho cả 2 bảng để tin nhắn hiện ngay.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1. Bảng
-- ---------------------------------------------------------------------
create table if not exists public.support_conversations (
  id                    uuid primary key default gen_random_uuid(),
  customer_id           uuid not null references public.profiles(id) on delete cascade,
  customer_name         text not null,                       -- chụp lại: nhân viên không đọc được profiles của khách
  branch_id             uuid references public.branches(id) on delete set null,   -- null = hỏi chung
  order_id              uuid references public.orders(id) on delete set null,
  status                text not null default 'open' check (status in ('open', 'closed')),
  assigned_staff_id     uuid references public.profiles(id) on delete set null,
  last_message_at       timestamptz not null default now(),
  last_message_preview  text,
  last_sender_role      text check (last_sender_role in ('customer', 'staff')),
  customer_unread       int not null default 0 check (customer_unread >= 0),
  staff_unread          int not null default 0 check (staff_unread >= 0),
  created_at            timestamptz not null default now()
);
create unique index if not exists support_conversations_one_open_idx
  on public.support_conversations(customer_id) where status = 'open';
create index if not exists support_conversations_inbox_idx
  on public.support_conversations(status, last_message_at desc);
create index if not exists support_conversations_branch_idx
  on public.support_conversations(branch_id, last_message_at desc);

create table if not exists public.support_messages (
  id               uuid primary key default gen_random_uuid(),
  conversation_id  uuid not null references public.support_conversations(id) on delete cascade,
  sender_id        uuid references public.profiles(id) on delete set null,
  sender_role      text not null check (sender_role in ('customer', 'staff')),
  sender_name      text not null,
  body             text not null check (char_length(btrim(body)) between 1 and 2000),
  product_id       uuid references public.products(id) on delete set null,   -- thẻ sản phẩm đính kèm
  order_id         uuid references public.orders(id) on delete set null,     -- thẻ đơn hàng đính kèm
  created_at       timestamptz not null default now()
);
create index if not exists support_messages_conversation_idx
  on public.support_messages(conversation_id, created_at);

-- Thông báo khi nhân viên trả lời (bảng của file 10)
alter table public.notifications add column if not exists support_conversation_id uuid
  references public.support_conversations(id) on delete cascade;
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('order_status', 'support_message'));


-- ---------------------------------------------------------------------
-- 2. Quyền xem
-- ---------------------------------------------------------------------
-- Nhân viên được hỗ trợ cuộc trò chuyện của chi nhánh này (null = hỏi chung)
create or replace function public.can_staff_support(p_branch_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and (p.role = 'admin'
           or (p.role = 'manager' and (p_branch_id is null or p.branch_id = p_branch_id))));
$$;
grant execute on function public.can_staff_support(uuid) to authenticated;

alter table public.support_conversations enable row level security;
alter table public.support_messages      enable row level security;

drop policy if exists "support_conversations: khách và nhân viên phụ trách" on public.support_conversations;
create policy "support_conversations: khách và nhân viên phụ trách"
  on public.support_conversations for select to authenticated
  using (customer_id = auth.uid() or public.can_staff_support(branch_id));

drop policy if exists "support_messages: theo cuộc trò chuyện" on public.support_messages;
create policy "support_messages: theo cuộc trò chuyện"
  on public.support_messages for select to authenticated
  using (exists (select 1 from public.support_conversations c
                 where c.id = conversation_id
                   and (c.customer_id = auth.uid() or public.can_staff_support(c.branch_id))));

revoke all on public.support_conversations, public.support_messages from anon;
revoke insert, update, delete on public.support_conversations, public.support_messages from authenticated;
grant select on public.support_conversations, public.support_messages to authenticated;


-- ---------------------------------------------------------------------
-- 3. Khách mở (hoặc lấy lại) cuộc trò chuyện
--    p_order_id: hỏi về một đơn của mình → chuyển cho chi nhánh của đơn.
-- ---------------------------------------------------------------------
create or replace function public.open_support_conversation(p_order_id uuid default null)
returns public.support_conversations
language plpgsql
security definer
set search_path = public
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
  select full_name into v_name from public.profiles where id = v_user;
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
    -- Câu hỏi chung chuyển thành câu hỏi về đơn: giao cho chi nhánh của đơn đó
    if p_order_id is not null and v_row.order_id is distinct from p_order_id then
      update public.support_conversations
      set order_id = p_order_id, branch_id = v_branch
      where id = v_row.id
      returning * into v_row;
    end if;
    return v_row;
  end if;

  insert into public.support_conversations (customer_id, customer_name, branch_id, order_id)
  values (v_user, v_name, v_branch, p_order_id)
  returning * into v_row;
  return v_row;
end;
$$;


-- ---------------------------------------------------------------------
-- 4. Gửi tin (khách hoặc nhân viên phụ trách)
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
      staff_unread         = case when v_role = 'customer' then staff_unread + 1 else 0 end,
      customer_unread      = case when v_role = 'staff' then customer_unread + 1 else 0 end,
      assigned_staff_id    = case when v_role = 'staff' then coalesce(assigned_staff_id, v_user) else assigned_staff_id end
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
-- 5. Đã đọc / đóng
-- ---------------------------------------------------------------------
create or replace function public.mark_support_read(p_conversation_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conv public.support_conversations;
begin
  select * into v_conv from public.support_conversations where id = p_conversation_id;
  if v_conv.id is null then
    raise exception 'CONVERSATION_NOT_FOUND: Không tìm thấy cuộc trò chuyện';
  end if;
  if v_conv.customer_id = auth.uid() then
    update public.support_conversations set customer_unread = 0 where id = v_conv.id and customer_unread <> 0;
    update public.notifications set read_at = now()
    where user_id = auth.uid() and support_conversation_id = v_conv.id and read_at is null;
  elsif public.can_staff_support(v_conv.branch_id) then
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
set search_path = public
as $$
declare
  v_conv public.support_conversations;
begin
  select * into v_conv from public.support_conversations where id = p_conversation_id for update;
  if v_conv.id is null or not (v_conv.customer_id = auth.uid() or public.can_staff_support(v_conv.branch_id)) then
    raise exception 'CONVERSATION_NOT_FOUND: Không tìm thấy cuộc trò chuyện';
  end if;
  update public.support_conversations
  set status = 'closed', staff_unread = 0
  where id = v_conv.id
  returning * into v_conv;
  return v_conv;
end;
$$;

revoke execute on function public.open_support_conversation(uuid)               from public, anon;
revoke execute on function public.send_support_message(uuid, text, uuid, uuid)  from public, anon;
revoke execute on function public.mark_support_read(uuid)                       from public, anon;
revoke execute on function public.close_support_conversation(uuid)              from public, anon;
grant execute on function public.open_support_conversation(uuid)               to authenticated;
grant execute on function public.send_support_message(uuid, text, uuid, uuid)  to authenticated;
grant execute on function public.mark_support_read(uuid)                       to authenticated;
grant execute on function public.close_support_conversation(uuid)              to authenticated;


-- ---------------------------------------------------------------------
-- 6. Realtime (chỉ có trên Supabase; máy test không có publication này)
-- ---------------------------------------------------------------------
do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['support_conversations', 'support_messages'] loop
      if not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end;
$$;

commit;

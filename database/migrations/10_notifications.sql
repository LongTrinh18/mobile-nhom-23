-- =====================================================================
-- 10_notifications.sql — Thông báo trạng thái đơn hàng cho khách
-- Chạy SAU 01 → 09 (đúng thứ tự tên file), trong Supabase SQL Editor.
-- Cả file là một transaction: lỗi ở đâu thì không có gì thay đổi.
-- Chạy lại nhiều lần vẫn an toàn (if not exists / create or replace).
--
--  1. Bảng notifications: mỗi lần đơn đổi trạng thái → 1 dòng cho chủ đơn.
--  2. Trigger trên orders tạo thông báo cho MỌI đường đổi trạng thái:
--     place_order (đặt mới), update_order_status (khách hủy, cửa hàng xử lý),
--     job pg_cron (tự hủy đơn pending quá 24 giờ, hết hạn nhận hàng).
--     Khách tự hủy đơn thì không báo lại cho chính khách.
--  3. Khách chỉ ĐỌC thông báo của mình; đánh dấu đã đọc qua hàm
--     mark_notifications_read (không ghi thẳng vào bảng).
--  4. Bật Realtime cho bảng (nếu project có publication supabase_realtime)
--     để app nhận thông báo mới ngay, không cần tải lại.
--  5. Đơn đã có trước file này: tạo 1 thông báo theo trạng thái hiện tại.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1. Bảng
-- ---------------------------------------------------------------------
create table if not exists public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  order_id    uuid references public.orders(id) on delete cascade,
  kind        text not null default 'order_status' check (kind in ('order_status')),
  status      text,                                  -- trạng thái đơn tại thời điểm báo
  title       text not null,
  body        text not null,
  read_at     timestamptz,                           -- null = chưa đọc
  created_at  timestamptz not null default now()
);
create index if not exists notifications_user_created_idx on public.notifications(user_id, created_at desc);
create index if not exists notifications_user_unread_idx  on public.notifications(user_id) where read_at is null;
create index if not exists notifications_order_idx         on public.notifications(order_id);

alter table public.notifications enable row level security;

drop policy if exists "notifications: khách xem thông báo của mình" on public.notifications;
create policy "notifications: khách xem thông báo của mình"
  on public.notifications for select to authenticated
  using (user_id = auth.uid());

-- Không ai ghi thẳng: thông báo do trigger tạo, đã đọc đi qua hàm.
revoke insert, update, delete on public.notifications from anon, authenticated;
revoke all on public.notifications from anon;
grant select on public.notifications to authenticated;


-- ---------------------------------------------------------------------
-- 2. Nội dung thông báo theo trạng thái (hàm NỘI BỘ)
-- ---------------------------------------------------------------------
create or replace function public._order_notification_text(p_order public.orders)
returns table (title text, body text)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_branch text;
  v_code   text := p_order.order_code;
begin
  select b.name into v_branch from public.branches b where b.id = p_order.branch_id;
  v_branch := coalesce(v_branch, 'cửa hàng');

  case p_order.status
    when 'pending' then
      title := 'Đặt hàng thành công';
      body  := 'Đơn ' || v_code || ' đã được ghi nhận. '
               || case when p_order.fulfillment_type = 'delivery'
                       then 'Cửa hàng sẽ xác nhận và giao cho bạn sớm.'
                       else v_branch || ' sẽ xác nhận đơn sớm.' end;
    when 'confirmed' then
      title := 'Đơn hàng đã được xác nhận';
      body  := v_branch || ' đang chuẩn bị đơn ' || v_code
               || case when p_order.fulfillment_type = 'delivery' then ' để giao cho bạn.' else '.' end;
    when 'ready_for_pickup' then
      title := 'Đơn hàng sẵn sàng nhận';
      body  := 'Mời bạn đến ' || v_branch || ' nhận đơn ' || v_code
               || coalesce(' trước ngày '
                    || to_char(p_order.pickup_deadline at time zone 'Asia/Ho_Chi_Minh', 'DD/MM/YYYY'), '')
               || '.';
    when 'completed' then
      title := 'Đã nhận hàng';
      body  := 'Bạn đã nhận đơn ' || v_code || ' tại ' || v_branch || '. Cảm ơn bạn đã mua sắm!';
    when 'shipping' then
      title := 'Đơn hàng đang được giao';
      body  := 'Đơn ' || v_code || ' đang trên đường giao. Shipper sẽ gọi số '
               || p_order.customer_phone || ' khi tới nơi.';
    when 'delivered' then
      title := 'Giao hàng thành công';
      body  := 'Đơn ' || v_code || ' đã được giao. Cảm ơn bạn đã mua sắm!';
    when 'delivery_failed' then
      title := 'Giao hàng không thành công';
      body  := 'Chưa giao được đơn ' || v_code || '. ' || v_branch || ' sẽ liên hệ lại với bạn.';
    when 'cancelled' then
      title := 'Đơn hàng đã bị hủy';
      body  := 'Đơn ' || v_code || ' đã bị hủy. Xem chi tiết trong mục Đơn hàng.';
    when 'expired' then
      title := 'Đơn hàng đã hết hạn nhận';
      body  := 'Đơn ' || v_code || ' đã quá hạn nhận tại ' || v_branch || ' nên đã được hủy.';
    else
      title := 'Cập nhật đơn hàng';
      body  := 'Đơn ' || v_code || ' vừa được cập nhật.';
  end case;
  return next;
end;
$$;
revoke execute on function public._order_notification_text(public.orders) from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- 3. Trigger: đơn mới hoặc đổi trạng thái → thông báo cho chủ đơn
-- ---------------------------------------------------------------------
create or replace function public._notify_order_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then
    return new;
  end if;
  -- Khách vừa tự bấm hủy: màn hình đã báo rồi, không cần thêm thông báo
  if new.status = 'cancelled' and auth.uid() is not distinct from new.user_id then
    return new;
  end if;

  insert into public.notifications (user_id, order_id, status, title, body)
  select new.user_id, new.id, new.status, t.title, t.body
  from public._order_notification_text(new) t;
  return new;
end;
$$;
revoke execute on function public._notify_order_status() from public, anon, authenticated;

drop trigger if exists orders_notify_status on public.orders;
create trigger orders_notify_status
  after insert or update of status on public.orders
  for each row execute function public._notify_order_status();


-- ---------------------------------------------------------------------
-- 4. Đánh dấu đã đọc
--    p_ids = null → đánh dấu tất cả. Trả về số thông báo vừa đánh dấu.
-- ---------------------------------------------------------------------
create or replace function public.mark_notifications_read(p_ids uuid[] default null)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user  uuid := auth.uid();
  v_count integer;
begin
  if v_user is null then
    raise exception 'NOT_AUTHENTICATED: Vui lòng đăng nhập';
  end if;

  update public.notifications n
  set read_at = now()
  where n.user_id = v_user
    and n.read_at is null
    and (p_ids is null or n.id = any(p_ids));
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke execute on function public.mark_notifications_read(uuid[]) from public, anon;
grant execute on function public.mark_notifications_read(uuid[]) to authenticated;


-- ---------------------------------------------------------------------
-- 5. Realtime (chỉ có trên Supabase; máy test không có publication này)
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime'
                       and schemaname = 'public' and tablename = 'notifications') then
    alter publication supabase_realtime add table public.notifications;
  end if;
end;
$$;


-- ---------------------------------------------------------------------
-- 6. Đơn có sẵn: 1 thông báo theo trạng thái hiện tại (đã đọc nếu đơn đã xong)
-- ---------------------------------------------------------------------
insert into public.notifications (user_id, order_id, status, title, body, read_at, created_at)
select o.user_id, o.id, o.status, t.title, t.body,
       case when o.status in ('completed', 'delivered', 'cancelled', 'expired') then o.updated_at end,
       o.updated_at
from public.orders o
cross join lateral public._order_notification_text(o) t
where not exists (select 1 from public.notifications n where n.order_id = o.id);

commit;

-- =====================================================================
-- 15_assistant_cards.sql — Trợ lý AI gửi kèm thẻ sản phẩm (ảnh, giá) và thẻ đơn hàng
-- Chạy SAU 01 → 14, trong Supabase SQL Editor. Một transaction; chạy lại an toàn.
--
--  1. support_messages.product_ids: tối đa 3 sản phẩm đính kèm một tin
--     (product_id cũ vẫn giữ = sản phẩm đầu tiên, để app cũ vẫn hiện 1 thẻ).
--  2. post_assistant_reply(): như post_assistant_message (file 13) nhưng nhận
--     nhiều sản phẩm + 1 đơn hàng. Chỉ service_role (Edge Function) gọi được.
--     Bỏ qua sản phẩm không còn bán và đơn KHÔNG thuộc khách của cuộc trò chuyện.
--  Hàm cũ post_assistant_message giữ nguyên: Edge Function bản cũ vẫn chạy cho tới khi deploy lại.
-- =====================================================================
begin;

alter table public.support_messages add column if not exists product_ids uuid[] not null default '{}';
alter table public.support_messages drop constraint if exists support_messages_product_ids_limit;
alter table public.support_messages add constraint support_messages_product_ids_limit check (cardinality(product_ids) <= 3);

create or replace function public.post_assistant_reply(
  p_conversation_id  uuid,
  p_body             text,
  p_product_ids      uuid[] default '{}',
  p_order_id         uuid   default null
)
returns public.support_messages
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conv     public.support_conversations;
  v_body     text := left(btrim(coalesce(p_body, '')), 2000);
  v_products uuid[];
  v_order    uuid;
  v_msg      public.support_messages;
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

  -- giữ thứ tự AI đưa ra, bỏ trùng, chỉ sản phẩm đang bán, tối đa 3
  select coalesce(array_agg(x.id order by x.pos), '{}') into v_products
  from (
    select distinct on (u.id) u.id, u.pos
    from unnest(coalesce(p_product_ids, '{}')) with ordinality as u(id, pos)
    join public.products p on p.id = u.id and p.is_active
    order by u.id, u.pos
  ) x;
  v_products := v_products[1:3];

  -- đơn hàng chỉ được gắn khi là đơn của chính khách trong cuộc trò chuyện
  select o.id into v_order from public.orders o where o.id = p_order_id and o.user_id = v_conv.customer_id;

  insert into public.support_messages (conversation_id, sender_id, sender_role, sender_name, body, product_id, product_ids, order_id)
  values (v_conv.id, null, 'assistant', 'Trợ lý AI', v_body, v_products[1], v_products, v_order)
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

revoke execute on function public.post_assistant_reply(uuid, text, uuid[], uuid) from public, anon, authenticated;
grant  execute on function public.post_assistant_reply(uuid, text, uuid[], uuid) to service_role;

commit;

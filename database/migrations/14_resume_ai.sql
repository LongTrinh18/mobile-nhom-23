-- =====================================================================
-- 14_resume_ai.sql — Bật lại Trợ lý AI cho cuộc trò chuyện đã chuyển nhân viên
-- Chạy SAU 01 → 13, trong Supabase SQL Editor. Một transaction; chạy lại an toàn.
--
-- resume_ai_assistant(conversation_id):
--   - Khách (chủ cuộc trò chuyện): nút "Hỏi Trợ lý AI".
--   - Nhân viên phụ trách / admin: nút "Trả cho AI" khi đã xử lý xong.
--   Đặt handled_by = 'ai', xóa lý do chuyển, nhân viên hết "chờ trả lời" (staff_unread = 0),
--   thêm 1 tin của trợ lý báo đã quay lại. Cuộc đã đóng thì không bật lại được.
-- =====================================================================
begin;

create or replace function public.resume_ai_assistant(p_conversation_id uuid)
returns public.support_conversations
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conv public.support_conversations;
  v_text text := 'Trợ lý AI đã quay lại. Bạn cứ hỏi tiếp nhé! Cần người thật thì bấm "Gặp nhân viên".';
begin
  select * into v_conv from public.support_conversations where id = p_conversation_id for update;
  if v_conv.id is null or not (v_conv.customer_id = auth.uid() or public.can_staff_support(v_conv.branch_id)) then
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

revoke execute on function public.resume_ai_assistant(uuid) from public, anon;
grant  execute on function public.resume_ai_assistant(uuid) to authenticated;

commit;

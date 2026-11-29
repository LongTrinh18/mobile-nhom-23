/** Chat khách ↔ nhân viên cửa hàng (database/migrations/11_support_chat.sql).
 * Endpoint: /rest/v1/support_conversations, /rest/v1/support_messages (chỉ đọc),
 *           /rest/v1/rpc/open_support_conversation, send_support_message, mark_support_read, close_support_conversation
 */
import type { RealtimeChannel } from '@supabase/supabase-js';
import { db } from './client';
import { unwrap } from './errors';
import type { SupportConversation, SupportMessage } from './types';

/** Khách: lấy cuộc trò chuyện đang mở (tạo mới nếu chưa có). orderId → chuyển cho chi nhánh của đơn. */
export async function openSupportConversation(orderId?: string): Promise<SupportConversation> {
  return unwrap(await db().rpc('open_support_conversation', { p_order_id: orderId ?? null })) as SupportConversation;
}

export async function getSupportConversation(id: string): Promise<SupportConversation> {
  return unwrap(await db().from('support_conversations').select('*').eq('id', id).single()) as SupportConversation;
}

/** Nhân viên: hộp thư (RLS chỉ trả các cuộc mình phụ trách). Khách: các cuộc của mình. */
export async function listSupportConversations(status: 'open' | 'closed' = 'open', limit = 100): Promise<SupportConversation[]> {
  return unwrap(await db().from('support_conversations').select('*')
    .eq('status', status).order('last_message_at', { ascending: false }).limit(limit)) as SupportConversation[];
}

export async function getSupportMessages(conversationId: string, limit = 200): Promise<SupportMessage[]> {
  const rows = unwrap(await db().from('support_messages').select('*')
    .eq('conversation_id', conversationId).order('created_at', { ascending: false }).limit(limit)) as SupportMessage[];
  return rows.reverse();
}

export async function sendSupportMessage(conversationId: string, body: string,
  attach?: { productId?: string; orderId?: string }): Promise<SupportMessage> {
  return unwrap(await db().rpc('send_support_message', {
    p_conversation_id: conversationId, p_body: body,
    p_product_id: attach?.productId ?? null, p_order_id: attach?.orderId ?? null,
  })) as SupportMessage;
}

export async function markSupportRead(conversationId: string): Promise<void> {
  unwrap(await db().rpc('mark_support_read', { p_conversation_id: conversationId }));
}

export async function closeSupportConversation(conversationId: string): Promise<SupportConversation> {
  return unwrap(await db().rpc('close_support_conversation', { p_conversation_id: conversationId })) as SupportConversation;
}

/**
 * Ask the AI assistant (Edge Function shop-assistant, file 13) to answer the latest customer message.
 * The answer itself arrives through Realtime as a new message. Returns the function's status.
 */
export async function askAssistant(conversationId: string): Promise<'answered' | 'handoff' | 'skipped'> {
  const { data, error } = await db().functions.invoke('shop-assistant', { body: { conversation_id: conversationId } });
  if (error) {
    // FunctionsHttpError keeps the raw Response: surface status + body so failures are diagnosable
    const response = (error as { context?: Response }).context;
    const detail = response && typeof response.text === 'function' ? `${response.status} ${(await response.text().catch(() => '')).slice(0, 300)}` : error.message;
    throw new Error('shop-assistant: ' + detail);
  }
  return (data as { status?: 'answered' | 'handoff' | 'skipped' })?.status ?? 'skipped';
}

/** Customer: "Gặp nhân viên" — the assistant stops and the chat shows up as waiting in the staff inbox. */
export async function handoffToStaff(conversationId: string, reason = 'customer_request'): Promise<SupportConversation> {
  return unwrap(await db().rpc('handoff_to_staff', { p_conversation_id: conversationId, p_reason: reason })) as SupportConversation;
}

/** Customer ("Hỏi Trợ lý AI") or staff ("Trả cho AI"): the assistant answers this chat again (file 14). */
export async function resumeAssistant(conversationId: string): Promise<SupportConversation> {
  return unwrap(await db().rpc('resume_ai_assistant', { p_conversation_id: conversationId })) as SupportConversation;
}

type Status = 'SUBSCRIBED' | 'TIMED_OUT' | 'CLOSED' | 'CHANNEL_ERROR';

/** Tin mới và thay đổi trạng thái của MỘT cuộc trò chuyện (Realtime áp dụng RLS). Trả về hàm hủy. */
export function subscribeSupportConversation(conversationId: string, handlers: {
  onMessage: (message: SupportMessage) => void;
  onConversation?: (conversation: SupportConversation) => void;
  onStatus?: (status: Status) => void;
}): () => void {
  const client = db();
  const channel: RealtimeChannel = client.channel('support:' + conversationId)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'support_messages', filter: 'conversation_id=eq.' + conversationId },
      payload => handlers.onMessage(payload.new as SupportMessage))
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'support_conversations', filter: 'id=eq.' + conversationId },
      payload => handlers.onConversation?.(payload.new as SupportConversation))
    .subscribe(status => handlers.onStatus?.(status));
  return () => { void client.removeChannel(channel); };
}

/** Nhân viên: mọi thay đổi ở hộp thư (cuộc mới, tin mới làm đổi last_message_at, đóng). Trả về hàm hủy. */
export function subscribeSupportInbox(onChange: () => void, onStatus?: (status: Status) => void): () => void {
  const client = db();
  const channel: RealtimeChannel = client.channel('support-inbox')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'support_conversations' }, () => onChange())
    .subscribe(status => onStatus?.(status));
  return () => { void client.removeChannel(channel); };
}

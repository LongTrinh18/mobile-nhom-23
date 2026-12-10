import { db } from './client';
import { unwrap } from './errors';
import type { SupportMessage } from './types';
import type { AdminSupportInbox, AdminSupportThread, SupportInboxScope } from '../types/admin-support';

export async function getAdminSupportInbox(input: { branchId: string | null; scope: SupportInboxScope; status: 'open' | 'closed'; handler: string; search: string; offset: number }): Promise<AdminSupportInbox> {
  return unwrap(await db().rpc('get_admin_support_inbox', { p_branch_id: input.branchId, p_scope: input.scope, p_status: input.status,
    p_handler: input.handler === 'all' ? null : input.handler, p_search: input.search || null, p_offset: input.offset, p_limit: 25 })) as AdminSupportInbox;
}
export async function getAdminSupportThread(id: string, before?: { created_at: string; id: string }): Promise<AdminSupportThread> {
  return unwrap(await db().rpc('get_admin_support_thread', { p_conversation_id: id, p_before_at: before?.created_at ?? null,
    p_before_id: before?.id ?? null, p_limit: 50 })) as AdminSupportThread;
}
export async function sendAdminSupportMessage(id: string, body: string, requestId: string): Promise<SupportMessage> {
  return unwrap(await db().rpc('send_admin_support_message', { p_conversation_id: id, p_body: body, p_request_id: requestId })) as SupportMessage;
}

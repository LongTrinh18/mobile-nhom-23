import type { SupportConversation, SupportMessage } from '../api/types';
export type AdminSupportConversation = SupportConversation & { branch_name: string | null; branch_code: string | null; order_code: string | null };
export type AdminSupportInbox = { total: number; unread_messages: number; items: AdminSupportConversation[] };
export type AdminSupportThread = { conversation: AdminSupportConversation; messages: SupportMessage[]; has_more: boolean };
export type SupportInboxScope = 'all' | 'branch' | 'general';

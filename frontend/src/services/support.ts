/** Pure helpers for the customer ↔ staff chat (database/migrations/11_support_chat.sql). */
import type { SupportMessage } from '../api/types';

export const SUPPORT_MAX_LENGTH = 2000; // = check constraint on support_messages.body

/** A message shown before the server confirmed it. */
export type ChatMessage = SupportMessage & { pending?: 'sending' | 'failed' };

export type ChatItem =
  | { type: 'day'; key: string; label: string }
  | { type: 'message'; key: string; message: ChatMessage; mine: boolean; first: boolean; last: boolean };

export const normalizeSupportBody = (raw: string) => raw.trim().slice(0, SUPPORT_MAX_LENGTH);

/** Adds incoming rows (Realtime, refetch or the send response) without duplicates, oldest first. */
export function mergeMessages(current: readonly ChatMessage[], incoming: readonly ChatMessage[]): ChatMessage[] {
  const byId = new Map<string, ChatMessage>();
  for (const message of [...current, ...incoming]) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
}

const pad = (n: number) => String(n).padStart(2, '0');
export const timeLabel = (iso: string) => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

export function dayLabel(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(now) - start(d)) / 86400000);
  if (diff === 0) return 'Hôm nay';
  if (diff === 1) return 'Hôm qua';
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

/** Bubbles from the same sender within this gap are grouped (one name label, tighter spacing). */
const GROUP_GAP_MS = 5 * 60 * 1000;

/**
 * Messages → list items with day separators and sender groups.
 * `viewer` decides which side is "mine": the customer sees their own messages on the right, staff see staff messages on the right.
 */
export function chatTimeline(messages: readonly ChatMessage[], viewer: 'customer' | 'staff', now: Date = new Date()): ChatItem[] {
  const items: ChatItem[] = [];
  let lastDay = '';
  messages.forEach((message, i) => {
    const day = dayLabel(message.created_at, now);
    if (day !== lastDay) { items.push({ type: 'day', key: 'day-' + message.created_at.slice(0, 10) + '-' + i, label: day }); lastDay = day; }
    const prev = messages[i - 1], next = messages[i + 1];
    const sameGroup = (a?: ChatMessage, b?: ChatMessage) => Boolean(a && b && a.sender_role === b.sender_role && a.sender_id === b.sender_id
      && dayLabel(a.created_at, now) === dayLabel(b.created_at, now)
      && Math.abs(new Date(b.created_at).getTime() - new Date(a.created_at).getTime()) <= GROUP_GAP_MS);
    // the assistant speaks for the store: on the staff side of the chat
    const mine = message.sender_role === viewer || (viewer === 'staff' && message.sender_role === 'assistant');
    items.push({ type: 'message', key: message.id, message, mine,
      first: !sameGroup(prev, message), last: !sameGroup(message, next) });
  });
  return items;
}

/** Ready-made first questions for an empty conversation. */
export const QUICK_QUESTIONS = [
  'Sản phẩm này còn size của tôi không?',
  'Khi nào đơn của tôi được xác nhận?',
  'Đổi trả hàng như thế nào?',
  'Cửa hàng mở cửa lúc mấy giờ?',
];

/** "Bạn: Dạ còn ạ" for the viewer's own last message in the inbox. */
export function inboxPreview(preview: string | null, lastSender: 'customer' | 'staff' | 'assistant' | null, viewer: 'customer' | 'staff'): string {
  if (!preview) return 'Chưa có tin nhắn';
  return (lastSender === 'assistant' ? 'AI: ' : lastSender === viewer ? 'Bạn: ' : '') + preview;
}

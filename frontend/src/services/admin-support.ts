import { mergeMessages, type ChatMessage } from './support';
import type { SupportMessage } from '../api/types';

export const isSupportAccessError = (error: unknown) => /CONVERSATION_NOT_FOUND|FORBIDDEN|NOT_AUTHENTICATED|permission denied|JWT/.test(String(error));
export function reconcileSupportMessages(current: readonly ChatMessage[], incoming: readonly SupportMessage[]): ChatMessage[] {
  const delivered = new Set(incoming.map(message => message.client_request_id).filter(Boolean));
  return mergeMessages(current.filter(message => !message.pending || !delivered.has(message.id.replace(/^local-/, ''))), incoming);
}

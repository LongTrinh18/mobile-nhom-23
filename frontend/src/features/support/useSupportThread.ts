import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { friendlyMessage } from '../../api/errors';
import {
  closeSupportConversation, getSupportConversation, getSupportMessages, markSupportRead, sendSupportMessage, subscribeSupportConversation,
} from '../../api/supportApi';
import type { SupportConversation } from '../../api/types';
import { mergeMessages, normalizeSupportBody, type ChatMessage } from '../../services/support';

/** Without Realtime the thread is re-fetched this often while open. */
const FALLBACK_POLL_MS = 15000;

/**
 * State of ONE conversation for either side. Loads, listens live (Realtime), marks read while open,
 * sends with an optimistic bubble (kept as "failed" with retry when the send fails).
 * Render the component that uses it with `key={conversationId}` so a new conversation starts from fresh state.
 */
export function useSupportThread(conversationId: string | null, viewer: 'customer' | 'staff') {
  const [conversation, setConversation] = useState<SupportConversation | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(Boolean(conversationId));
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const current = useRef(conversationId);

  const refresh = useCallback(async () => {
    const id = current.current;
    if (!id) return;
    try {
      const [conv, rows] = await Promise.all([getSupportConversation(id), getSupportMessages(id)]);
      if (current.current !== id) return;
      setConversation(conv);
      // keep local bubbles that are still sending / failed
      setMessages(prev => mergeMessages(prev.filter(m => m.pending), rows));
      setError(null);
      if ((viewer === 'customer' ? conv.customer_unread : conv.staff_unread) > 0) void markSupportRead(id).catch(() => {});
    } catch (e) {
      if (current.current === id) setError(friendlyMessage(e));
    } finally {
      if (current.current === id) setLoading(false);
    }
  }, [viewer]);

  useEffect(() => {
    current.current = conversationId;
    if (!conversationId) return;
    void refresh();
    let poll: ReturnType<typeof setInterval> | null = null;
    const unsubscribe = subscribeSupportConversation(conversationId, {
      onMessage: message => {
        if (current.current !== conversationId) return;
        setMessages(prev => mergeMessages(prev, [message]));
        // a message from the other side while this screen is open is read immediately
        if (message.sender_role !== viewer) void markSupportRead(conversationId).catch(() => {});
      },
      onConversation: conv => { if (current.current === conversationId) setConversation(conv); },
      onStatus: status => {
        const ok = status === 'SUBSCRIBED';
        setLive(ok);
        if (ok) { if (poll) { clearInterval(poll); poll = null; } void refresh(); }
        else if (!poll) poll = setInterval(() => { void refresh(); }, FALLBACK_POLL_MS);
      },
    });
    const appState = AppState.addEventListener('change', next => { if (next === 'active') void refresh(); });
    return () => { unsubscribe(); appState.remove(); if (poll) clearInterval(poll); };
  }, [conversationId, viewer, refresh]);

  const send = useCallback(async (raw: string, attach?: { productId?: string; orderId?: string }, retryOf?: string) => {
    const id = current.current;
    const body = normalizeSupportBody(raw);
    if (!id || !body) return false;
    const tempId = retryOf ?? 'local-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
    const temp: ChatMessage = { id: tempId, conversation_id: id, sender_id: null, sender_role: viewer, sender_name: '', body,
      product_id: attach?.productId ?? null, order_id: attach?.orderId ?? null, created_at: new Date().toISOString(), pending: 'sending' };
    setMessages(prev => mergeMessages(prev.filter(m => m.id !== tempId), [temp]));
    try {
      const saved = await sendSupportMessage(id, body, attach);
      if (current.current === id) setMessages(prev => mergeMessages(prev.filter(m => m.id !== tempId), [saved]));
      return true;
    } catch (e) {
      if (current.current === id) {
        setMessages(prev => prev.map(m => m.id === tempId ? { ...m, pending: 'failed' } : m));
        setError(friendlyMessage(e));
      }
      return false;
    }
  }, [viewer]);

  const retry = useCallback((message: ChatMessage) => send(message.body,
    { productId: message.product_id ?? undefined, orderId: message.order_id ?? undefined }, message.id), [send]);
  const discard = useCallback((message: ChatMessage) => setMessages(prev => prev.filter(m => m.id !== message.id)), []);

  const close = useCallback(async () => {
    const id = current.current;
    if (!id) return;
    try { const conv = await closeSupportConversation(id); if (current.current === id) setConversation(conv); }
    catch (e) { setError(friendlyMessage(e)); }
  }, []);

  return { conversation, messages, loading, error, live, refresh, send, retry, discard, close, clearError: () => setError(null) };
}

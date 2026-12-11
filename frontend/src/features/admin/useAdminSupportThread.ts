import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { getAdminSupportThread, sendAdminSupportMessage } from '../../api/adminSupportApi';
import { adminErrorMessage } from '../../api/adminWorkspaceApi';
import { closeSupportConversation, markSupportRead, subscribeSupportConversation } from '../../api/supportApi';
import { isSupportAccessError, reconcileSupportMessages } from '../../services/admin-support';
import { normalizeSupportBody, type ChatMessage } from '../../services/support';
import { uuidv4 } from '../../lib/uuid';
import type { AdminSupportConversation } from '../../types/admin-support';
import { useAdmin } from './AdminContext';

export function useAdminSupportThread(id: string) {
  const { refresh: refreshAccess } = useAdmin();
  const [conversation, setConversation] = useState<AdminSupportConversation | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true), [error, setError] = useState<string | null>(null), [live, setLive] = useState(false);
  const [hasMore, setHasMore] = useState(false), [loadingOlder, setLoadingOlder] = useState(false);
  const mounted = useRef(false), sequence = useRef(0), sending = useRef(false), reading = useRef(false), older = useRef(false);
  const earliest = useRef<{ created_at: string; id: string } | undefined>(undefined);
  const fail = useCallback((failure: unknown) => {
    if (!mounted.current) return;
    setError(adminErrorMessage(failure));
    if (isSupportAccessError(failure)) {
      ++sequence.current; setLoading(false);
      setConversation(null); setMessages([]); earliest.current = undefined; setHasMore(false);
      void refreshAccess();
    }
  }, [refreshAccess]);
  const refresh = useCallback(async () => {
    const request = ++sequence.current;
    try {
      const data = await getAdminSupportThread(id);
      if (!mounted.current || sequence.current !== request) return;
      setConversation(data.conversation);
      setMessages(previous => reconcileSupportMessages(previous, data.messages));
      if (!earliest.current) { earliest.current = data.messages[0]; setHasMore(data.has_more); }
      setError(null);
      if (data.conversation.staff_unread && !reading.current) {
        reading.current = true;
        void markSupportRead(id).catch(fail).finally(() => { reading.current = false; });
      }
    } catch (failure) { if (mounted.current && sequence.current === request) fail(failure); }
    finally { if (mounted.current && sequence.current === request) setLoading(false); }
  }, [id, fail]);
  useEffect(() => {
    mounted.current = true; ++sequence.current;
    const initial = setTimeout(() => { void refresh(); }, 0);
    // Always revalidate periodically: assignments/roles can change without a conversation event.
    const timer = setInterval(() => { void refresh(); }, 15000);
    const stop = subscribeSupportConversation(id, { onMessage: () => { void refresh(); }, onConversation: () => { void refresh(); },
      onStatus: status => { if (mounted.current) { setLive(status === 'SUBSCRIBED'); if (status === 'SUBSCRIBED') void refresh(); } } });
    const listener = AppState.addEventListener('change', state => { if (state === 'active') void refresh(); });
    return () => { mounted.current = false; clearTimeout(initial); clearInterval(timer); stop(); listener.remove(); };
  }, [id, refresh]);
  const loadOlder = useCallback(async () => {
    if (!earliest.current || older.current) return;
    const version = sequence.current;
    older.current = true; setLoadingOlder(true);
    try {
      const data = await getAdminSupportThread(id, earliest.current);
      if (!mounted.current || sequence.current !== version) return;
      setConversation(data.conversation); setMessages(previous => reconcileSupportMessages(previous, data.messages));
      earliest.current = data.messages[0] ?? earliest.current; setHasMore(data.has_more);
    } catch (failure) { fail(failure); }
    finally { older.current = false; if (mounted.current) setLoadingOlder(false); }
  }, [id, fail]);
  const send = useCallback(async (raw: string, _attach?: { productId?: string; orderId?: string }, retryOf?: string) => {
    const body = normalizeSupportBody(raw);
    if (!mounted.current || sending.current || !body) return false;
    sending.current = true;
    const requestId = retryOf?.replace(/^local-/, '') ?? uuidv4(), tempId = 'local-' + requestId;
    const temp: ChatMessage = { id: tempId, conversation_id: id, sender_id: null, sender_role: 'staff', sender_name: '', body,
      product_id: null, order_id: null, created_at: new Date().toISOString(), pending: 'sending' };
    setMessages(previous => reconcileSupportMessages(previous.filter(message => message.id !== tempId), [temp]));
    try {
      const saved = await sendAdminSupportMessage(id, body, requestId);
      if (!mounted.current) return false;
      setMessages(previous => reconcileSupportMessages(previous, [saved])); void refresh();
      return true;
    } catch (failure) {
      if (mounted.current) {
        setMessages(previous => previous.map(message => message.id === tempId ? { ...message, pending: 'failed' } : message));
        fail(failure); void refresh();
      }
      return false;
    } finally { sending.current = false; }
  }, [id, fail, refresh]);
  const retry = useCallback((message: ChatMessage) => send(message.body, undefined, message.id), [send]);
  const discard = useCallback((message: ChatMessage) => setMessages(previous => previous.filter(item => item.id !== message.id)), []);
  const close = useCallback(async () => {
    try { const result = await closeSupportConversation(id); if (mounted.current) { setConversation(previous => previous ? { ...previous, ...result } : null); void refresh(); } }
    catch (failure) { fail(failure); }
  }, [id, fail, refresh]);
  return { conversation, messages, loading, error, live, refresh, send, retry, discard, close,
    clearError: () => setError(null), hasMore, loadingOlder, loadOlder };
}

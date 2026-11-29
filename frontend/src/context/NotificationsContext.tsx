import { createContext, useCallback, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { AppState } from 'react-native';
import { friendlyMessage } from '../api/errors';
import { getNotifications, markNotificationsRead, subscribeNotifications } from '../api/notificationApi';
import type { AppNotification } from '../api/types';
import { hasSupabaseConfig } from '../lib/supabase';
import { mergeNotifications } from '../services/notifications';
import { useAuth } from './AuthContext';

type NotificationsApi = {
  items: AppNotification[];
  unreadCount: number;
  loading: boolean;
  error: string | null;
  /** true while new notifications arrive live (Supabase Realtime) */
  live: boolean;
  refresh: () => Promise<void>;
  markRead: (ids: string[]) => Promise<void>;
  markAllRead: () => Promise<void>;
};

const NotificationsContext = createContext<NotificationsApi | null>(null);
/** Without Realtime (e.g. migration 10 not run yet) the list is re-fetched this often while the app is open. */
const FALLBACK_POLL_MS = 60000;

export function NotificationsProvider({ children }: PropsWithChildren) {
  const { user } = useAuth();
  const userId = hasSupabaseConfig ? user?.id ?? null : null;
  const [state, setState] = useState<{ owner: string | null; items: AppNotification[]; error: string | null; loaded: boolean }>(
    { owner: null, items: [], error: null, loaded: false });
  const [live, setLive] = useState(false);
  const owner = useRef<string | null>(null);
  const request = useRef(0);

  const refresh = useCallback(async () => {
    const id = owner.current, req = ++request.current;
    if (!id) return;
    try {
      const items = await getNotifications();
      if (owner.current === id && request.current === req) setState({ owner: id, items, error: null, loaded: true });
    } catch (e) {
      if (owner.current === id && request.current === req) setState(prev => ({ ...prev, owner: id, error: friendlyMessage(e), loaded: true }));
    }
  }, []);

  useEffect(() => {
    owner.current = userId; ++request.current;
    setState({ owner: userId, items: [], error: null, loaded: false }); setLive(false);
    if (!userId) return;
    void refresh();
    let poll: ReturnType<typeof setInterval> | null = null;
    const unsubscribe = subscribeNotifications(userId, incoming => {
      if (owner.current !== userId) return;
      setState(prev => prev.owner === userId ? { ...prev, items: mergeNotifications(prev.items, [incoming]) } : prev);
    }, status => {
      if (owner.current !== userId) return;
      const ok = status === 'SUBSCRIBED';
      setLive(ok);
      if (ok) {
        if (poll) { clearInterval(poll); poll = null; }
        void refresh(); // catch anything created while the channel was connecting / reconnecting
      } else if (!poll) poll = setInterval(() => { void refresh(); }, FALLBACK_POLL_MS);
    });
    const appState = AppState.addEventListener('change', next => { if (next === 'active') void refresh(); });
    return () => { unsubscribe(); appState.remove(); if (poll) clearInterval(poll); };
  }, [userId, refresh]);

  const markRead = useCallback(async (ids: string[]) => {
    const id = owner.current;
    if (!id || !ids.length) return;
    const now = new Date().toISOString();
    setState(prev => prev.owner === id ? { ...prev, items: prev.items.map(item => ids.includes(item.id) && !item.read_at ? { ...item, read_at: now } : item) } : prev);
    try { await markNotificationsRead(ids); } catch { await refresh(); }
  }, [refresh]);

  const markAllRead = useCallback(async () => {
    const id = owner.current;
    if (!id) return;
    const now = new Date().toISOString();
    setState(prev => prev.owner === id ? { ...prev, items: prev.items.map(item => item.read_at ? item : { ...item, read_at: now }) } : prev);
    try { await markNotificationsRead(); } catch { await refresh(); }
  }, [refresh]);

  const current = state.owner === userId ? state : { items: [], error: null, loaded: false };
  const unreadCount = current.items.filter(item => !item.read_at).length;
  return <NotificationsContext.Provider value={{ items: current.items, unreadCount, loading: Boolean(userId) && !current.loaded,
    error: current.error, live, refresh, markRead, markAllRead }}>{children}</NotificationsContext.Provider>;
}

export function useNotifications(): NotificationsApi {
  const value = useContext(NotificationsContext);
  if (!value) throw new Error('useNotifications must be used inside NotificationsProvider');
  return value;
}

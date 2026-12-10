import { createContext, useCallback, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { AppState, Platform } from 'react-native';
import { adminErrorMessage, getAdminContext } from '../../api/adminWorkspaceApi';
import { useAuth } from '../../context/AuthContext';
import { resolveAdminBranch } from '../../services/admin-access';
import type { AdminContext as StaffContext } from '../../types/admin';

type AdminState = {
  context: StaffContext | null; loading: boolean; error: string | null; branchId: string | null;
  scopeKey: string; refresh: () => Promise<void>; selectBranch: (id: string | null) => void;
};
const Context = createContext<AdminState | null>(null);

export function AdminProvider({ children }: PropsWithChildren) {
  const { user, initializing } = useAuth();
  const userId = user?.id ?? null;
  const epoch = useRef(0);
  const owner = useRef<string | null>(null);
  const [state, setState] = useState<{ owner: string | null; context: StaffContext | null; loading: boolean; error: string | null }>({
    owner: null, context: null, loading: true, error: null,
  });
  const [selection, setSelection] = useState<{ owner: string; branch: string | null } | null>(null);
  const [sessionUser, setSessionUser] = useState(userId);
  // Reset provider state before children render a new identity, without remounting the login form.
  if (sessionUser !== userId) {
    setSessionUser(userId);
    setState({ owner: userId, context: null, loading: Boolean(userId), error: null });
    setSelection(null);
  }
  const refresh = useCallback(async () => {
    const id = owner.current;
    if (!id) return;
    const request = ++epoch.current;
    // The shell hides content during revalidation but keeps forms mounted (e.g. returning from a file picker).
    setState(previous => ({ owner: id, context: previous.owner === id ? previous.context : null, loading: true, error: null }));
    try {
      const context = await getAdminContext();
      if (owner.current === id && epoch.current === request && context.user_id === id)
        setState({ owner: id, context, loading: false, error: null });
    } catch (error) {
      if (owner.current === id && epoch.current === request)
        setState({ owner: id, context: null, loading: false, error: adminErrorMessage(error) });
    }
  }, []);

  useEffect(() => {
    owner.current = userId;
    const request = ++epoch.current;
    let active = true;
    if (!initializing && userId) {
      getAdminContext().then(context => {
        if (active && epoch.current === request && context.user_id === userId)
          setState({ owner: userId, context, loading: false, error: null });
      }).catch(error => {
        if (active && epoch.current === request)
          setState({ owner: userId, context: null, loading: false, error: adminErrorMessage(error) });
      });
    }
    return () => { active = false; owner.current = null; };
  }, [userId, initializing]);

  useEffect(() => {
    if (!userId) return;
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const focus = () => { void refresh(); };
      window.addEventListener('focus', focus);
      return () => window.removeEventListener('focus', focus);
    }
    const subscription = AppState.addEventListener('change', status => { if (status === 'active') void refresh(); });
    return () => subscription.remove();
  }, [userId, refresh]);

  const context = state.owner === userId ? state.context : null;
  const ownerKey = context ? context.user_id + ':' + context.role + ':' + (context.branch_id ?? 'all') : '';
  const selected = selection?.owner === ownerKey ? selection.branch : null;
  const branchId = context?.role === 'manager' ? context.branch_id
    : selected && context?.branches.some(branch => branch.id === selected) ? selected : null;
  const scopeKey = ownerKey + ':' + (branchId ?? 'all');
  function selectBranch(id: string | null) {
    if (context) setSelection({ owner: ownerKey, branch: resolveAdminBranch(context, id) });
  }
  return <Context.Provider value={{ context, branchId, scopeKey, selectBranch, refresh,
    loading: initializing || state.owner !== userId || state.loading, error: state.owner === userId ? state.error : null }}>
    {children}
  </Context.Provider>;
}
export function useAdmin() {
  const context = useContext(Context);
  if (!context) throw new Error('useAdmin requires AdminProvider');
  return context;
}

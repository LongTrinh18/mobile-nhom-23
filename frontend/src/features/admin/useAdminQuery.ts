import { useCallback, useEffect, useState } from 'react';
import { adminErrorMessage } from '../../api/adminWorkspaceApi';
import { useAdmin } from './AdminContext';

export function useAdminQuery<T>(loader: () => Promise<T>, resourceKey: string) {
  const { scopeKey, context, refresh } = useAdmin();
  const [attempt, setAttempt] = useState(0);
  const key = scopeKey + ':' + resourceKey + ':' + attempt;
  const enabled = Boolean(context);
  const [state, setState] = useState<{ key: string; data: T | null; error: string | null; loading: boolean } | null>(null);
  const retry = useCallback(() => setAttempt(value => value + 1), []);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    loader().then(data => { if (active) setState({ key, data, error: null, loading: false }); }).catch(error => {
      if (!active) return;
      setState({ key, data: null, error: adminErrorMessage(error), loading: false });
      if (/FORBIDDEN|NOT_AUTHENTICATED|permission denied/.test(String(error))) void refresh();
    });
    return () => { active = false; };
  }, [key, loader, attempt, enabled, refresh]);
  // Never render rows from a previous user, branch or search while the new request is pending.
  return { data: state?.key === key ? state.data : null, error: state?.key === key ? state.error : null,
    loading: state?.key !== key || state.loading, retry };
}

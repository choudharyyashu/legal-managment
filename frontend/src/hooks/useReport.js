import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Loads a report and loads it again when `load` changes (wrap it in useCallback). Figures of an earlier choice are
 * dropped at once, and an answer that arrives after a newer question is ignored.
 */
export function useReport(load) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const mine = ++latest.current;
    setState({ data: null, error: null, loading: true });
    try {
      const data = await load();
      if (mine === latest.current) setState({ data, error: null, loading: false });
    } catch (err) {
      if (mine === latest.current) setState({ data: null, error: err?.message || 'Please try again.', loading: false });
    }
  }, [load]);

  useEffect(() => {
    reload();
    return () => {
      latest.current++;
    };
  }, [reload]);

  return { ...state, reload };
}

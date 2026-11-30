import { useCallback, useEffect, useRef, useState } from 'react';

function parse<T>(raw: string | null, initial: T, sanitize?: (raw: unknown) => T | undefined): T {
  if (raw == null) return initial;
  try {
    const value: unknown = JSON.parse(raw);
    return sanitize ? (sanitize(value) ?? initial) : (value as T);
  } catch {
    return initial;
  }
}

/**
 * useState persisted in localStorage.
 *  - Tolerates blocked storage and corrupt data: `sanitize` validates what was read back and returns
 *    undefined to fall back to `initial`.
 *  - Stays in sync with other tabs through the `storage` event, so a stale tab can never overwrite
 *    changes (e.g. new favorites) that another tab saved.
 */
export function useLocalStorage<T>(key: string, initial: T, sanitize?: (raw: unknown) => T | undefined) {
  // Latest `initial` / `sanitize` for use inside the long-lived storage listener.
  const initialRef = useRef(initial);
  const sanitizeRef = useRef(sanitize);
  useEffect(() => {
    initialRef.current = initial;
    sanitizeRef.current = sanitize;
  });

  const [value, setValue] = useState<T>(() => {
    try {
      return parse(window.localStorage.getItem(key), initial, sanitize);
    } catch {
      return initial;
    }
  });

  const skipFirstWrite = useRef(true);
  useEffect(() => {
    if (skipFirstWrite.current) {
      skipFirstWrite.current = false;
      return;
    }
    try {
      const next = JSON.stringify(value);
      // Skip no-op writes (also what stops a value received from another tab being echoed back).
      if (window.localStorage.getItem(key) !== next) window.localStorage.setItem(key, next);
    } catch {
      /* storage unavailable or full – keep working in memory */
    }
  }, [key, value]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.storageArea !== window.localStorage) return;
      if (e.key !== null && e.key !== key) return;
      // e.key === null means storage was cleared in another tab → fall back to the default.
      setValue(parse(e.key === null ? null : e.newValue, initialRef.current, sanitizeRef.current));
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [key]);

  const set = useCallback((v: T | ((prev: T) => T)) => setValue(v), []);
  return [value, set] as const;
}

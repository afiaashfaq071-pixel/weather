import { useCallback, useEffect, useRef, useState } from 'react';
import { FORECAST_TTL, getForecast } from '../api/openMeteo';
import { onRefreshAll } from '../api/refreshBus';
import type { Forecast, Location } from '../types';

/** After reconnecting, data older than this is refreshed (younger data is still fresh enough). */
export const RECONNECT_STALE_MS = 60_000;

interface State {
  /** Coordinates the data/error belong to, so a different location never shows stale values. */
  key: string | null;
  data: Forecast | null;
  refreshing: boolean;
  error: string | null;
}

export function useForecast(location: Location | null) {
  const lat = location?.latitude;
  const lon = location?.longitude;
  const key = lat == null || lon == null ? null : `${lat},${lon}`;
  const [state, setState] = useState<State>({ key: null, data: null, refreshing: false, error: null });
  const [nonce, setNonce] = useState(0);
  const force = useRef(false);

  useEffect(() => {
    if (lat == null || lon == null) return;
    let cancelled = false; // set on cleanup so a response for an old location can never be applied
    const k = `${lat},${lon}`;
    const isRefresh = force.current;
    force.current = false;
    setState((s) => (s.key === k && s.data ? { ...s, refreshing: isRefresh, error: null } : { key: k, data: null, refreshing: false, error: null }));
    // If the connection returns while this request is still on the wire and the request then fails (it
    // was started offline), no further `online` event will come — so retry once in that case.
    let cameOnline = false;
    const onOnline = () => {
      cameOnline = true;
    };
    window.addEventListener('online', onOnline);
    getForecast(lat, lon, isRefresh)
      .then((data) => {
        if (!cancelled) setState({ key: k, data, refreshing: false, error: null });
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        if (cameOnline) {
          force.current = true;
          setNonce((n) => n + 1);
          return;
        }
        const message = e instanceof Error ? e.message : 'Something went wrong while loading the weather.';
        setState((s) => ({ key: k, data: s.key === k ? s.data : null, refreshing: false, error: message }));
      });
    return () => {
      cancelled = true;
      window.removeEventListener('online', onOnline);
    };
  }, [lat, lon, nonce]);

  const refresh = useCallback(() => {
    force.current = true;
    setNonce((n) => n + 1);
  }, []);

  // One global "Refresh" press refetches every forecast that is on screen.
  useEffect(() => (key === null ? undefined : onRefreshAll(refresh)), [key, refresh]);

  const current = state.key === key;
  const data = current ? state.data : null;
  const error = current ? state.error : null;
  const hasError = error !== null;

  // Recover automatically when the connection comes back: retry a failed load, and refresh data that
  // may have gone stale while offline. Requests for the same place are shared by the API layer,
  // so several cards showing one city (or a double `online` event) still make a single request.
  const fetchedAtNow = data?.fetchedAt;
  const busy = current && state.refreshing;
  const latest = useRef({ hasError, fetchedAt: fetchedAtNow, busy });
  latest.current = { hasError, fetchedAt: fetchedAtNow, busy };
  useEffect(() => {
    if (key === null) return;
    const onOnline = () => {
      const { hasError: failed, fetchedAt: at, busy: inFlight } = latest.current;
      if (inFlight) return; // the in-flight request retries itself if it fails (see the fetch effect)
      if (failed || (at !== undefined && Date.now() - at > RECONNECT_STALE_MS)) refresh();
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [key, refresh]);

  // …and refresh data that went stale while the tab sat in the background.
  const fetchedAt = data?.fetchedAt;
  useEffect(() => {
    if (fetchedAt === undefined) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - fetchedAt > FORECAST_TTL) refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [fetchedAt, refresh]);

  return {
    data,
    loading: key !== null && !data && !error,
    refreshing: current && state.refreshing,
    error,
    refresh,
  };
}

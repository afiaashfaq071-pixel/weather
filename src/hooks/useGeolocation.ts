import { useCallback, useEffect, useRef, useState } from 'react';
import { roundCoord } from '../api/openMeteo';

export interface GeoFix {
  latitude: number;
  longitude: number;
}

/** After this long without an answer we tell the user the browser is probably waiting for permission. */
const SLOW_AFTER_MS = 6000;

/**
 * Browser geolocation with proper life-cycle handling:
 *  - pressing the button again while waiting CANCELS (an unanswered permission prompt can't trap the UI);
 *  - answers that arrive after a cancel, or after the component unmounted, are ignored;
 *  - every failure maps to a plain-language message.
 */
export function useGeolocation(onFix: (fix: GeoFix) => void) {
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const attempt = useRef(0); // id of the latest request; older callbacks compare against it and bail out
  const pending = useRef(false);
  const onFixRef = useRef(onFix);
  useEffect(() => {
    onFixRef.current = onFix;
  });

  // Invalidate any in-flight request on unmount.
  useEffect(
    () => () => {
      attempt.current += 1;
    },
    [],
  );

  // "Still waiting…" hint while the browser is (probably) showing its permission prompt.
  useEffect(() => {
    setSlow(false);
    if (!busy) return;
    const t = window.setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => window.clearTimeout(t);
  }, [busy]);

  const finish = useCallback(() => {
    pending.current = false;
    setBusy(false);
  }, []);

  const locate = useCallback(() => {
    if (pending.current) {
      attempt.current += 1; // second press = cancel; the late answer (if any) will be ignored
      finish();
      return;
    }
    if (!navigator.geolocation) {
      setError('Your browser does not support location access. Search for a city instead.');
      return;
    }
    if (!window.isSecureContext) {
      setError('Location access needs a secure (https) connection. Search for a city instead.');
      return;
    }
    const id = ++attempt.current;
    pending.current = true;
    setBusy(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (id !== attempt.current) return;
        finish();
        const latitude = roundCoord(pos.coords.latitude);
        const longitude = roundCoord(pos.coords.longitude);
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
          setError('Your device returned an invalid location. Search for a city instead.');
          return;
        }
        onFixRef.current({ latitude, longitude });
      },
      (err) => {
        if (id !== attempt.current) return;
        finish();
        setError(
          err.code === err.PERMISSION_DENIED
            ? 'Location access was blocked. Allow it in your browser settings, or search for a city.'
            : err.code === err.TIMEOUT
              ? 'Finding your location took too long. Please try again.'
              : 'Your location is unavailable right now. Search for a city instead.',
        );
      },
      // maximumAge 0: the user explicitly asked for "where I am now", so never reuse an old fix.
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 0 },
    );
  }, [finish]);

  const clearError = useCallback(() => setError(null), []);

  return { locate, busy, slow: busy && slow, error, clearError };
}

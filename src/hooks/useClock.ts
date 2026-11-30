import { useEffect, useState } from 'react';
import { zoneClock } from '../utils/format';

/**
 * Ticking local time for an IANA time zone.
 * Ticks exactly on each minute boundary (so the displayed minute is never up to 15 s late) and
 * re-syncs immediately when the tab becomes visible again, because browsers throttle background timers.
 */
export function useClock(timeZone: string | undefined) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let timer = 0;
    const schedule = () => {
      const d = new Date();
      const untilNextMinute = 60_000 - (d.getSeconds() * 1000 + d.getMilliseconds());
      timer = window.setTimeout(() => {
        setNow(new Date());
        schedule();
      }, untilNextMinute + 50);
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') setNow(new Date());
    };
    schedule();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  return timeZone ? zoneClock(timeZone, now) : null;
}

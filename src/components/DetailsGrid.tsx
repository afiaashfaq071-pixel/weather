import type { ReactNode } from 'react';
import type { Forecast, Unit } from '../types';
import { compass, daylight, distance, fmtTime, isNum, parseLocal, percent, pressure, rain, speed, temp } from '../utils/format';
import { cssVars } from '../utils/style';
import { uvLabel } from '../utils/weather';
import { Icon, type IconName } from './Icon';

function Tile({ icon, title, children, foot, i }: { icon: IconName; title: string; children: ReactNode; foot?: ReactNode; i: number }) {
  return (
    <div className="glass reveal flex min-w-0 flex-col justify-between gap-3 p-4" style={cssVars({ '--i': 3 + i * 0.4 })}>
      <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted">
        <Icon name={icon} size={15} /> {title}
      </h3>
      <div>
        <div className="tnum text-2xl font-semibold leading-tight">{children}</div>
        {foot && <div className="mt-1 text-xs text-muted">{foot}</div>}
      </div>
    </div>
  );
}

const clamp = (n: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, n));

/** Share of daylight elapsed (0–100), or null when sunrise/sunset/now can't be trusted. */
function daylightProgress(now: string, sunrise: string | null | undefined, sunset: string | null | undefined): number | null {
  if (!sunrise || !sunset) return null;
  const t = parseLocal(now).getTime();
  const a = parseLocal(sunrise).getTime();
  const b = parseLocal(sunset).getTime();
  if (![t, a, b].every(Number.isFinite) || b <= a) return null;
  return clamp(((t - a) / (b - a)) * 100);
}

export function DetailsGrid({ data, unit }: { data: Forecast; unit: Unit }) {
  const c = data.current;
  const today = data.daily[0];
  const sunPct = daylightProgress(c.time, today?.sunrise, today?.sunset);
  const uv = today?.uv ?? null;
  const toward = isNum(c.windDir) ? compass((c.windDir + 180) % 360) : null;

  return (
    <section aria-label="Weather details" className="min-w-0">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Tile i={0} icon="thermo" title="Feels like" foot={`Actual ${temp(c.temp, unit)}`}>
          {temp(c.feels, unit)}
        </Tile>
        <Tile
          i={1}
          icon="drop"
          title="Humidity"
          foot={
            isNum(c.humidity) ? (
              <div className="h-1.5 overflow-hidden rounded-full bg-fg/15" aria-hidden="true">
                <div className="h-full rounded-full bg-sky" style={{ width: `${clamp(c.humidity)}%` }} />
              </div>
            ) : (
              'Not reported'
            )
          }
        >
          {percent(c.humidity)}
        </Tile>
        <Tile i={2} icon="wind" title="Wind" foot={isNum(c.windDir) ? `From ${compass(c.windDir)} (${Math.round(c.windDir)}°)` : 'Direction unavailable'}>
          <span className="flex items-center gap-2">
            {speed(c.windSpeed, unit)}
            {isNum(c.windDir) && (
              <Icon
                name="arrow"
                size={20}
                className="text-sky transition-transform duration-700"
                style={{ transform: `rotate(${c.windDir + 180}deg)` }}
                aria-label={`Wind blowing towards ${toward ?? 'unknown'}`}
                role="img"
              />
            )}
          </span>
        </Tile>
        <Tile i={3} icon="eye" title="Visibility" foot={isNum(c.visibility) ? undefined : 'Not reported here'}>
          {distance(c.visibility, unit)}
        </Tile>
        <Tile i={4} icon="drop" title="Precipitation" foot={`Today total ${rain(today?.precipSum ?? null, unit)}`}>
          {rain(c.precip, unit)}
        </Tile>
        <Tile i={5} icon="uv" title="UV index" foot={`Peak today · ${uvLabel(uv)}`}>
          {isNum(uv) ? Math.round(uv * 10) / 10 : '—'}
        </Tile>
        <Tile i={6} icon="gauge" title="Pressure" foot="Sea level">
          {pressure(c.pressure, unit)}
        </Tile>
        <Tile i={7} icon="cloud" title="Cloud cover">
          {percent(c.cloud)}
        </Tile>
        <Tile
          i={8}
          icon="sunrise"
          title="Sunrise · Sunset"
          foot={
            <>
              {sunPct !== null && (
                <div className="mb-1.5 h-1.5 overflow-hidden rounded-full bg-fg/15" aria-hidden="true">
                  <div className="h-full rounded-full bg-gradient-to-r from-amber-300 to-sky" style={{ width: `${sunPct}%` }} />
                </div>
              )}
              {daylight(today?.sunrise ?? null, today?.sunset ?? null)} of daylight
            </>
          }
        >
          <span className="flex flex-col text-lg leading-snug">
            <span className="flex items-center gap-1.5">
              <Icon name="sunrise" size={16} className="text-amber-300" />
              {fmtTime(today?.sunrise ?? null)}
            </span>
            <span className="flex items-center gap-1.5">
              <Icon name="sunset" size={16} className="text-orange-300" />
              {fmtTime(today?.sunset ?? null)}
            </span>
          </span>
        </Tile>
      </div>
    </section>
  );
}

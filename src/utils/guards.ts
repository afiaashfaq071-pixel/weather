import type { Location, Theme, Unit } from '../types';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Validate a value read back from localStorage (it may be corrupt, hand-edited or from an older version). */
export function parseLocation(v: unknown): Location | undefined {
  if (!isObj(v)) return undefined;
  const { id, name, country, admin1, latitude, longitude, timezone, isCurrent } = v;
  if (typeof id !== 'string' || !id || typeof name !== 'string' || !name) return undefined;
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return undefined;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return undefined;
  const loc: Location = { id, name, country: typeof country === 'string' ? country : '', latitude, longitude };
  if (typeof admin1 === 'string' && admin1) loc.admin1 = admin1;
  if (typeof timezone === 'string' && timezone) loc.timezone = timezone;
  if (isCurrent === true) loc.isCurrent = true;
  return loc;
}

/** Keep every valid location, drop the rest, remove duplicate ids. */
export function parseLocationList(v: unknown): Location[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const seen = new Set<string>();
  const out: Location[] = [];
  for (const item of v) {
    const loc = parseLocation(item);
    if (loc && !seen.has(loc.id)) {
      seen.add(loc.id);
      out.push(loc);
    }
  }
  return out;
}

export const parseUnit = (v: unknown): Unit | undefined => (v === 'metric' || v === 'imperial' ? v : undefined);
export const parseTheme = (v: unknown): Theme | undefined => (v === 'dark' || v === 'light' ? v : undefined);

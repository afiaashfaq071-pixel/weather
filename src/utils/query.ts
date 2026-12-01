/**
 * Validation of what the user typed into the city search, done BEFORE any request is made.
 *
 *  empty    – nothing (or only whitespace)                       → ask for a city name
 *  symbols  – no letters or digits at all ("///,,,", "@@@@")      → "Please enter a valid city name."
 *  badnumber– digits only but not plausible as a postal code      → explain what is accepted
 *  postal   – digits only, 3–10 digits                            → postal-code search (results must match the code)
 *  text     – anything containing a letter                        → normal place-name search
 *
 * `value` is the cleaned text that is actually sent to the geocoder (unsupported punctuation removed,
 * whitespace collapsed, leading/trailing punctuation trimmed). Letters from any alphabet, accents, spaces,
 * hyphens, apostrophes, periods, commas and parentheses are kept, so "São Paulo", "Saint-Étienne",
 * "Xi'an", "St. John’s" and "東京" are unaffected.
 */
export type QueryKind = 'empty' | 'symbols' | 'badnumber' | 'postal' | 'text';
export interface ParsedQuery {
  kind: QueryKind;
  value: string;
}

export const POSTAL_MIN = 3;
export const POSTAL_MAX = 10;

export function parseQuery(raw: string): ParsedQuery {
  const spaced = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!spaced) return { kind: 'empty', value: '' };
  if (!/[\p{L}\p{N}]/u.test(spaced)) return { kind: 'symbols', value: '' };

  const cleaned = spaced
    .replace(/[^\p{L}\p{M}\p{N}\s'’.,()-]/gu, ' ') // drop symbols such as / @ # ! ? * " : ;
    .replace(/\s+/g, ' ')
    .replace(/^[^\p{L}\p{N}]+/u, '') // leading punctuation
    .replace(/[^\p{L}\p{N}.)]+$/u, '') // trailing punctuation (a final "." or ")" is legitimate: "St.")
    .trim();

  if (!/\p{L}/u.test(cleaned)) {
    // digits and separators only, e.g. "91786", "123 45", "123-45"
    const digits = cleaned.replace(/[\s'’.,()-]/g, '');
    return digits.length >= POSTAL_MIN && digits.length <= POSTAL_MAX ? { kind: 'postal', value: digits } : { kind: 'badnumber', value: digits };
  }
  return { kind: 'text', value: cleaned };
}

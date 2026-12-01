import { useEffect, useId, useRef, useState } from 'react';
import type { FocusEvent, KeyboardEvent } from 'react';
import { searchCities } from '../api/openMeteo';
import { useDebounce } from '../hooks/useDebounce';
import type { Location } from '../types';
import { parseQuery, POSTAL_MAX, POSTAL_MIN } from '../utils/query';
import { Icon } from './Icon';

interface Props {
  onSelect: (loc: Location) => void;
  recents: Location[];
  onClearRecents: () => void;
  placeholder?: string;
  className?: string;
}

const MIN_CHARS = 2;
const describe = (l: Location) => [l.admin1, l.country].filter(Boolean).join(', ');

/** Results are only ever shown together with the query they answer, so they can never be stale. */
interface Answer {
  q: string;
  items: Location[];
}
type Failure = { q: string; message: string } | null;

export function SearchBox({ onSelect, recents, onClearRecents, placeholder = 'Search any city worldwide…', className = '' }: Props) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [failure, setFailure] = useState<Failure>(null);
  const [retry, setRetry] = useState(0);
  const debounced = useDebounce(query, 350);
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  // Validate BEFORE searching: only real place names / plausible postal codes ever reach the geocoder.
  const parsed = parseQuery(query);
  const dparsed = parseQuery(debounced);
  const searchable = (p: ReturnType<typeof parseQuery>) => p.kind === 'postal' || (p.kind === 'text' && p.value.length >= MIN_CHARS);
  const searching = searchable(parsed);
  const q = searching ? parsed.value : ''; // the exact cleaned text an answer must belong to
  const dq = searchable(dparsed) ? dparsed.value : '';
  const postal = parsed.kind === 'postal';
  const emptyInput = parsed.kind === 'empty';
  const invalid = parsed.kind === 'symbols' ? 'Please enter a valid city name.' : parsed.kind === 'badnumber' ? `Please enter a city name, or a postal code with ${POSTAL_MIN}–${POSTAL_MAX} digits.` : null;

  // Fetch for the debounced query. `cancelled` guarantees only the latest request may update state.
  useEffect(() => {
    if (!dq) {
      setAnswer(null);
      setFailure(null);
      return;
    }
    let cancelled = false;
    // Connection came back while this request was in flight, then it failed → retry once (no later event will).
    let cameOnline = false;
    const onOnline = () => {
      cameOnline = true;
    };
    window.addEventListener('online', onOnline);
    setFailure(null);
    searchCities(dq)
      .then((items) => {
        if (cancelled) return;
        setAnswer({ q: dq, items });
        setActive(0);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        if (cameOnline) {
          setRetry((n) => n + 1);
          return;
        }
        setFailure({ q: dq, message: e instanceof Error ? e.message : 'Search failed. Please try again.' });
      });
    return () => {
      cancelled = true;
      window.removeEventListener('online', onOnline);
    };
  }, [dq, retry]);

  // A failed search is retried once when the connection returns — but only while it is still the
  // search the user is looking at (a changed query will be fetched by the effect above anyway).
  const failedFor = failure?.q ?? null;
  useEffect(() => {
    if (failedFor === null || failedFor !== q) return;
    const onOnline = () => setRetry((n) => n + 1);
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [failedFor, q]);

  // What the panel may show right now – every branch is tied to the *current* text, never an older query.
  const shown = searching && answer !== null && answer.q === q ? answer : null;
  const answered = shown !== null;
  const failed = searching && failure !== null && failure.q === q;
  const loading = searching && !answered && !failed;
  const items: Location[] = shown ? shown.items : emptyInput ? recents : [];
  const showingRecents = emptyInput && recents.length > 0;
  const prompt = emptyInput && recents.length === 0;
  const empty = answered && items.length === 0;
  const hint = parsed.kind === 'text' && !searching;
  const showPanel = open;
  const hasList = showPanel && items.length > 0;

  useEffect(() => {
    if (hasList) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [active, hasList, listId]);

  const choose = (loc: Location) => {
    onSelect(loc);
    setQuery('');
    setOpen(false);
    // `answer` / `failure` stay: each is tied to the exact query it answers, so they can never be shown
    // for different text, and keeping them lets an immediate re-search of the same text show instantly.
    inputRef.current?.blur();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const n = items.length;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (!open) setOpen(true);
        else if (n) setActive((a) => (a + 1) % n);
        break;
      case 'ArrowUp':
        e.preventDefault();
        if (!open) setOpen(true);
        else if (n) setActive((a) => (a - 1 + n) % n);
        break;
      case 'Home':
        if (hasList) {
          e.preventDefault();
          setActive(0);
        }
        break;
      case 'End':
        if (hasList) {
          e.preventDefault();
          setActive(n - 1);
        }
        break;
      case 'Enter': {
        const pick = items[active];
        if (hasList && pick) {
          e.preventDefault();
          choose(pick);
        }
        break;
      }
      case 'Escape':
        if (open) setOpen(false);
        else setQuery('');
        break;
      case 'Tab':
        setOpen(false);
        break;
    }
  };

  const onBlur = (e: FocusEvent<HTMLDivElement>) => {
    if (!wrapRef.current?.contains(e.relatedTarget as Node | null)) setOpen(false);
  };

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  const liveMessage = !showPanel
    ? ''
    : invalid
      ? invalid
      : prompt
        ? 'Enter a city name to search.'
        : failed
      ? (failure?.message ?? '')
      : loading
        ? 'Searching…'
        : empty
          ? `No locations found for ${postal ? 'postal code ' : ''}${q}.`
          : hasList
            ? `${items.length} ${showingRecents ? 'recent searches' : items.length === 1 ? 'result' : 'results'} available. Use the up and down arrow keys, then Enter to select.`
            : '';

  return (
    <div ref={wrapRef} className={`relative ${className}`} onBlur={onBlur}>
      <div className="glass flex h-12 items-center gap-3 rounded-2xl px-4 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/50">
        <Icon name="search" className="shrink-0 text-muted" />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            setActive(0);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          // 16px on phones prevents iOS from zooming the page when the field is focused.
          className="search-input min-w-0 flex-1 bg-transparent text-base placeholder:text-muted sm:text-[15px]"
          role="combobox"
          aria-haspopup="listbox"
          aria-expanded={showPanel}
          aria-controls={hasList ? listId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={hasList ? `${listId}-${active}` : undefined}
          aria-busy={loading}
          aria-label="Search for a city"
          autoComplete="off"
          autoCapitalize="words"
          spellCheck={false}
          enterKeyHint="search"
        />
        {loading && <span aria-hidden="true" className="spin h-4 w-4 shrink-0 rounded-full border-2 border-muted border-t-accent" />}
        {query && !loading && (
          <button
            type="button"
            aria-label="Clear search"
            className="-mr-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted hover:text-fg"
            onClick={() => {
              setQuery('');
              inputRef.current?.focus();
            }}
          >
            <Icon name="x" size={18} />
          </button>
        )}
      </div>

      <div role="status" aria-live="polite" className="sr-only">
        {liveMessage}
      </div>

      {showPanel && (
        <div className="pop-in glass absolute left-0 right-0 top-14 z-40 max-h-[min(24rem,60dvh)] overflow-y-auto rounded-2xl p-2" style={{ background: 'var(--glass-strong)' }}>
          {showingRecents && (
            <div className="flex items-center justify-between px-3 pb-1 pt-1.5 text-xs font-medium uppercase tracking-wider text-muted">
              <span>Recent searches</span>
              <button type="button" className="rounded-md px-1.5 py-1 normal-case tracking-normal hover:text-fg" onClick={onClearRecents}>
                Clear
              </button>
            </div>
          )}
          {prompt && <p className="p-3 text-sm text-muted">Enter a city name to search.</p>}
          {invalid && (
            <p className="flex items-start gap-2 p-3 text-sm">
              <Icon name="alert" size={16} className="mt-0.5 shrink-0 text-amber-400" />
              {invalid}
            </p>
          )}
          {hint && <p className="p-3 text-sm text-muted">Keep typing — enter at least {MIN_CHARS} characters to search.</p>}
          {failed && (
            <div className="flex flex-col items-start gap-2 p-3 text-sm">
              <p className="flex items-start gap-2">
                <Icon name="alert" size={16} className="mt-0.5 shrink-0 text-amber-400" />
                {failure?.message}
              </p>
              <button type="button" className="btn" onClick={() => setRetry((n) => n + 1)}>
                Try again
              </button>
            </div>
          )}
          {loading && (
            <div className="space-y-2 p-2" aria-hidden="true">
              <div className="skeleton h-10" />
              <div className="skeleton h-10" />
            </div>
          )}
          {empty && (
            <p className="p-3 text-sm text-muted">
              {postal ? `No locations found for postal code ${q}. Check the code, or search by city name.` : `No locations found for “${q}”. Try a different spelling or a nearby city.`}
            </p>
          )}
          {hasList && (
            <ul id={listId} role="listbox" aria-label={showingRecents ? 'Recent searches' : 'Search results'}>
              {items.map((loc, i) => (
                <li
                  key={`${loc.id}-${i}`}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(loc)}
                  onMouseMove={() => i !== active && setActive(i)}
                  className={`flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 transition-colors ${i === active ? 'bg-accent/20' : ''}`}
                >
                  <Icon name={showingRecents ? 'clock' : 'pin'} size={16} className="shrink-0 text-muted" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-medium">{loc.name}</span>
                    <span className="block truncate text-xs text-muted">{describe(loc) || 'Unknown region'}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

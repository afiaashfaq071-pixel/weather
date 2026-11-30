import type { CSSProperties } from 'react';

/** Typed helper for setting CSS custom properties (e.g. the staggered `--i` reveal delay). */
export const cssVars = (vars: Record<`--${string}`, string | number>): CSSProperties => vars as CSSProperties;

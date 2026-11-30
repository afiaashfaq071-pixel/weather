import { useId } from 'react';
import { isKnownCode, kindFromCode, labelFromCode } from '../utils/weather';

const CLOUD = 'M18 46h26a11 11 0 0 0 2-21.8A15 15 0 0 0 17.5 27 10 10 0 0 0 18 46Z';

interface Props {
  code: number | null;
  isDay?: boolean;
  size?: number;
  animated?: boolean;
  className?: string;
  /** Hide from assistive tech when the condition is already written out next to the icon. */
  decorative?: boolean;
}

/** Illustrated weather glyphs built from inline SVG (no image requests, nothing to break). */
export function WeatherIcon({ code, isDay = true, size = 64, animated = false, className = '', decorative = false }: Props) {
  const uid = useId().replace(/:/g, '');
  const a11y = decorative ? { 'aria-hidden': true as const } : { role: 'img' as const, 'aria-label': isKnownCode(code) ? labelFromCode(code) : 'Condition unavailable' };
  if (!isKnownCode(code)) {
    // Missing OR unrecognised code: show a neutral placeholder rather than implying a condition we don't know.
    return (
      <svg width={size} height={size} viewBox="0 0 64 64" {...a11y} className={className}>
        <path d={CLOUD} fill="none" stroke="currentColor" strokeWidth="2.5" strokeDasharray="4 5" strokeLinecap="round" opacity="0.5" />
        <g fill="currentColor" opacity="0.6">
          <circle cx="24" cy="34" r="2.4" />
          <circle cx="32" cy="34" r="2.4" />
          <circle cx="40" cy="34" r="2.4" />
        </g>
      </svg>
    );
  }
  const kind = kindFromCode(code);
  const dark = kind === 'rain' || kind === 'drizzle' || kind === 'thunder';
  const cloudStops = dark ? ['#e2e8f0', '#8fa3b8'] : isDay ? ['#ffffff', '#c9d6e4'] : ['#e8eef5', '#8ea0b6'];

  const sun = (x: number, y: number, s: number) => (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <g className={animated ? 'spin-slow' : ''} stroke="#FBBF24" strokeWidth="2.6" strokeLinecap="round">
        {Array.from({ length: 8 }, (_, i) => (
          <line key={i} x1="0" y1="-17" x2="0" y2="-22" transform={`rotate(${i * 45})`} />
        ))}
      </g>
      <circle r="12" fill={`url(#sun${uid})`} />
    </g>
  );
  const moon = (x: number, y: number, s: number) => (
    <path
      transform={`translate(${x} ${y}) scale(${s})`}
      d="M4 -15 A15 15 0 1 0 16 8 A12 12 0 0 1 4 -15Z"
      fill={`url(#moon${uid})`}
      stroke="rgba(71,85,105,0.5)"
      strokeWidth="1"
    />
  );
  const cloud = (dx = 0, dy = 0, s = 1, opacity = 1) => (
    <path
      d={CLOUD}
      transform={`translate(${dx} ${dy}) scale(${s})`}
      fill={`url(#cloud${uid})`}
      stroke="rgba(71,85,105,0.45)"
      strokeWidth="1.2"
      opacity={opacity}
      className={animated ? 'drift' : ''}
    />
  );

  let body;
  switch (kind) {
    case 'clear':
      body = isDay ? sun(32, 32, 1.25) : (
        <>
          {moon(30, 33, 1.5)}
          <circle cx="48" cy="14" r="1.6" fill="#e2e8f0" />
          <circle cx="52" cy="26" r="1.2" fill="#e2e8f0" />
          <circle cx="14" cy="12" r="1.2" fill="#e2e8f0" />
        </>
      );
      break;
    case 'partly':
      body = (
        <>
          {isDay ? sun(24, 24, 0.95) : moon(22, 26, 1.05)}
          {cloud(2, 2)}
        </>
      );
      break;
    case 'cloudy':
      body = (
        <>
          {cloud(10, -10, 0.8, 0.7)}
          {cloud(-2, 2)}
        </>
      );
      break;
    case 'fog':
      body = (
        <>
          {cloud(0, -6)}
          <g stroke="#cbd5e1" strokeWidth="3" strokeLinecap="round" opacity="0.9">
            <line x1="16" y1="46" x2="48" y2="46" />
            <line x1="22" y1="53" x2="52" y2="53" />
            <line x1="14" y1="60" x2="40" y2="60" />
          </g>
        </>
      );
      break;
    case 'drizzle':
    case 'rain':
      body = (
        <>
          {cloud(0, -8)}
          <g stroke="#38BDF8" strokeWidth="3" strokeLinecap="round">
            {(kind === 'rain' ? [24, 33, 42] : [27, 39]).map((x) => (
              <line key={x} className={animated ? 'drop' : ''} x1={x} y1="44" x2={x - 3} y2="52" />
            ))}
          </g>
        </>
      );
      break;
    case 'snow':
      body = (
        <>
          {cloud(0, -8)}
          <g fill="#f1f5f9">
            {[24, 33, 42].map((x, i) => (
              <circle key={x} className={animated ? 'drop' : ''} cx={x} cy={i === 1 ? 54 : 50} r="2.6" />
            ))}
          </g>
        </>
      );
      break;
    case 'thunder':
      body = (
        <>
          {cloud(0, -10)}
          <polygon points="34,38 24,52 31,52 28,62 41,46 33,46 37,38" fill="#FACC15" stroke="#F59E0B" strokeWidth="1" strokeLinejoin="round" />
        </>
      );
      break;
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      {...a11y}
      className={`${animated ? 'float' : ''} ${className}`}
    >
      <defs>
        <radialGradient id={`sun${uid}`} cx="35%" cy="30%" r="75%">
          <stop offset="0" stopColor="#FEF3C7" />
          <stop offset="0.55" stopColor="#FBBF24" />
          <stop offset="1" stopColor="#F59E0B" />
        </radialGradient>
        <linearGradient id={`moon${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#F8FAFC" />
          <stop offset="1" stopColor="#BAE6FD" />
        </linearGradient>
        <linearGradient id={`cloud${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={cloudStops[0]} />
          <stop offset="1" stopColor={cloudStops[1]} />
        </linearGradient>
      </defs>
      {body}
    </svg>
  );
}

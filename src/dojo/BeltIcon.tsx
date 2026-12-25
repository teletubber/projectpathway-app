import type { Belt } from './belts';

/** A knotted belt in its color, or a ninja. */
export default function BeltIcon({ belt, size = 40 }: { belt: Belt; size?: number }) {
  if (belt.id === 'belt-ninja') return <span style={{ fontSize: size * 0.8, lineHeight: 1 }} aria-hidden="true">🥷</span>;
  return (
    <svg className="belt-icon" viewBox="0 0 48 32" width={size} height={(size * 32) / 48} aria-hidden="true">
      <g fill={belt.color} stroke="#77727c" strokeWidth="1.2" strokeLinejoin="round">
        <path d="M22 14L13 29l6 2 8-14z" />
        <path d="M26 14l9 15-6 2-8-14z" />
        <rect x="1.5" y="7" width="45" height="8" rx="2" />
        <rect x="18.5" y="5" width="11" height="12" rx="3" />
      </g>
    </svg>
  );
}

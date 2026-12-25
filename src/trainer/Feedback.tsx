// Small pieces shown while playing a line: the progress bar above the board,
// the "Perfect!" pop-up, the ten Perfect boxes and the mastery crown.
import { useEffect, useState, type ReactNode } from 'react';
import { PERFECTS_FOR_MASTERY, type Crown as CrownKind } from '../practice/progress';

/** How far through the line the player is. */
export function LineProgress({ ply, total }: { ply: number; total: number }) {
  const pct = total ? Math.min(100, (100 * ply) / total) : 0;
  return (
    <div className="line-progress" title={`Move ${Math.min(ply, total)} of ${total}`}>
      <div className="line-progress-fill" style={{ width: `${pct}%` }} />
    </div>
  );
}

/** The board with room for the "Perfect!" pop-up on top. Change `burst` to show it again. */
export function BoardStage({ burst, children }: { burst: number; children: ReactNode }) {
  // The pop-up is removed once it has slid off the board.
  const [shown, setShown] = useState(0);
  useEffect(() => setShown(burst), [burst]);
  return (
    <div className="board-stage">
      {children}
      {shown > 0 && (
        <div key={shown} className="perfect-burst" aria-live="polite" onAnimationEnd={() => setShown(0)}>
          Perfect!
        </div>
      )}
    </div>
  );
}

/** A golden crown; dusty when the course hasn't been practiced for a while. */
export function Crown({ kind = 'shiny', size = 16, title }: { kind?: Exclude<CrownKind, 'none'>; size?: number; title?: string }) {
  const label = title ?? (kind === 'dusty' ? 'Mastered, but it has been over 3 months. Practice to clean the crown!' : 'Mastered');
  return (
    <span className={`crown ${kind}`} title={label} aria-label={label}>
      <svg viewBox="0 0 24 20" width={size} height={(size * 20) / 24} aria-hidden="true">
        <path className="crown-body" d="M2 6l5 4 5-8 5 8 5-4-2 11H4L2 6z" />
        <rect className="crown-band" x="4" y="15.5" width="16" height="3" rx="1" />
        <circle className="crown-gem" cx="12" cy="11" r="1.6" />
        {kind === 'dusty' && (
          <g className="crown-dust">
            <circle cx="6" cy="12" r="1.1" />
            <circle cx="16.5" cy="9.5" r="1.3" />
            <circle cx="9" cy="16.5" r="0.9" />
            <circle cx="18" cy="15" r="1" />
            <circle cx="12.5" cy="5.5" r="0.8" />
            <path d="M3 9.5l2.5 1.2M19 7l2 1.5" strokeWidth="0.7" />
          </g>
        )}
      </svg>
    </span>
  );
}

/** Ten boxes, one purple "!" for each Perfect on this line; a crown once mastered. */
export function PerfectBoxes({ perfects }: { perfects: number }) {
  const filled = Math.min(perfects, PERFECTS_FOR_MASTERY);
  const mastered = perfects >= PERFECTS_FOR_MASTERY;
  return (
    <div className="perfect-boxes" title={mastered ? 'Line mastered!' : `${filled} of ${PERFECTS_FOR_MASTERY} Perfects: finish the line with no mistakes to fill a box`}>
      <span className="perfect-boxes-label">{mastered ? <><Crown size={15} /> Mastered</> : `Perfects ${filled}/${PERFECTS_FOR_MASTERY}`}</span>
      <span className="perfect-boxes-row">
        {Array.from({ length: PERFECTS_FOR_MASTERY }, (_, i) => (
          <span key={i} className={`perfect-box${i < filled ? ' on' : ''}`}>{i < filled ? '!' : ''}</span>
        ))}
      </span>
    </div>
  );
}

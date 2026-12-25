import { useState } from 'react';
import { evalLabel, whiteChances } from './evals';
import { moveLabel } from './explain';
import type { Review } from './review';

const W = 360;
const H = 84;

/** Who was winning through the game: light is White's share, dark is Black's. Click to jump to a move. */
export default function EvalGraph({ review, ply, onJump }: { review: Review; ply: number | null; onJump: (ply: number) => void }) {
  const [hover, setHover] = useState<number | null>(null);
  const n = review.evals.length - 1;
  const x = (i: number) => (n ? (i / n) * W : 0);
  const y = (i: number) => H - (whiteChances(review.evals[i]) / 100) * H;
  const points = review.evals.map((_, i) => `${x(i).toFixed(1)},${y(i).toFixed(1)}`).join(' L');
  const at = (e: React.PointerEvent) => {
    const box = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(n, Math.round(((e.clientX - box.left) / box.width) * n)));
  };
  const label = (i: number) => `${i ? moveLabel(i - 1, review.moves[i - 1].san) : 'Start'} · ${evalLabel(review.evals[i])}`;
  return (
    <div className="eval-graph">
      <div
        className="eval-graph-plot"
        role="img"
        aria-label="Graph of who was winning during the game. The move list has the same information."
        onPointerMove={(e) => setHover(at(e))}
        onPointerLeave={() => setHover(null)}
        onClick={(e) => onJump(at(e as unknown as React.PointerEvent))}
      >
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
          <path className="graph-white" d={`M0,${H} L${points} L${W},${H} Z`} />
          <line className="graph-middle" x1="0" x2={W} y1={H / 2} y2={H / 2} />
          {ply !== null && <line className="graph-now" x1={x(ply)} x2={x(ply)} y1="0" y2={H} />}
          {hover !== null && <line className="graph-hover" x1={x(hover)} x2={x(hover)} y1="0" y2={H} />}
        </svg>
        {review.moves
          .filter((m) => m.judgment === 'blunder' || m.judgment === 'mistake')
          .map((m) => (
            <span key={m.ply} className={`graph-dot ${m.judgment}`} style={{ left: `${(x(m.ply + 1) / W) * 100}%`, top: `${(y(m.ply + 1) / H) * 100}%` }} />
          ))}
        {hover !== null && (
          <span className="graph-tip" style={hover > n / 2 ? { right: `${100 - (hover / n) * 100}%` } : { left: `${(hover / Math.max(1, n)) * 100}%` }}>{label(hover)}</span>
        )}
      </div>
      <div className="graph-key muted small"><span>Light: White's chances</span><span><i className="graph-dot mistake" /> mistake <i className="graph-dot blunder" /> blunder</span></div>
    </div>
  );
}

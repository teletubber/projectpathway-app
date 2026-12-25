import type { Evaluation } from '../engine/engine';

/** Turns an evaluation into "how full is White's part of the bar" (0–100). */
function whiteShare(ev: Evaluation | null): number {
  if (!ev) return 50;
  if (ev.result === 'white-wins') return 100;
  if (ev.result === 'black-wins') return 0;
  if (ev.mate !== undefined) return ev.mate > 0 ? 100 : 0;
  const cp = ev.cp ?? 0;
  // Same curve Lichess uses: big advantages fill the bar gradually.
  const winning = 2 / (1 + Math.exp(-0.00368208 * cp)) - 1;
  return 50 + 50 * winning;
}

export function formatEval(ev: Evaluation | null): string {
  if (!ev) return '…';
  if (ev.result === 'white-wins') return '1-0';
  if (ev.result === 'black-wins') return '0-1';
  if (ev.result === 'draw') return '½-½';
  if (ev.mate !== undefined) return `${ev.mate > 0 ? '' : '-'}M${Math.abs(ev.mate)}`;
  const pawns = (ev.cp ?? 0) / 100;
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)}`;
}

interface Props {
  evaluation: Evaluation | null;
  /** Which side is at the bottom of the board; the bar matches it. */
  orientation: 'white' | 'black';
  hidden?: boolean;
}

export default function EvalBar({ evaluation, orientation, hidden }: Props) {
  const white = whiteShare(evaluation);
  const label = formatEval(evaluation);
  const whiteAhead = white >= 50;
  const flipped = orientation === 'black';

  return (
    <div className={`evalbar${flipped ? ' flipped' : ''}${hidden ? ' hidden' : ''}`} title="Stockfish evaluation">
      <div className="evalbar-white" style={{ height: `${hidden ? 50 : white}%` }} />
      {!hidden && (
        <span className={`evalbar-label ${whiteAhead ? 'on-white' : 'on-black'}`}>{label}</span>
      )}
    </div>
  );
}

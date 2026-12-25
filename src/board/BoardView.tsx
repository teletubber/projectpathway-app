import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import Board, { type Arrow } from './Board';
import EvalBar from './EvalBar';
import MoveList from './MoveList';
import {
  backToMainLine, branchLength, fenAt, lastMoveAt, movesUpTo, playMove, step,
  type Cursor, type Line,
} from './gameTree';
import { useEvaluation } from '../engine/useEvaluation';
import CoachTabs from '../coach/CoachPanel';
import type { CoachContext } from '../coach/prompt';

interface Props {
  /** The line to show, e.g. a course line. */
  initialLine: Line;
  /** Optional arrows/highlights for the current main-line position (used by courses). */
  annotationsFor?: (cursor: Cursor) => {
    arrows?: Arrow[];
    highlights?: Record<string, 'green' | 'red' | 'blue' | 'yellow'>;
  };
  mainLineLabel?: string;
  /** Start this many moves into the line (default: the starting position). */
  initialPly?: number;
  /** Extra content for the side panel, given where we are. */
  sideExtra?: (info: SideInfo) => ReactNode;
  /** Where to put extra side content: above the move list (default) or below it. */
  sidePlacement?: 'above' | 'below';
  /** Board orientation to start with. */
  initialOrientation?: 'white' | 'black';
  /** Name of the coach conversation for this board. */
  coachChat: string;
  /** What the coach should know besides the moves on the board. */
  coachInfo?: (cursor: Cursor) => Omit<CoachContext, 'history' | 'moves'>;
  /** Marks beside main-line moves, by ply. */
  marks?: Record<number, { text: string; kind: string }>;
  /** Jumps to a main-line move whenever this object changes. */
  jumpTo?: { ply: number } | null;
  /** Told whenever the position on the board changes. */
  onCursor?: (cursor: Cursor) => void;
}

export interface SideInfo {
  fen: string;
  /** Positions from the start up to now. */
  history: string[];
  cursor: Cursor;
  line: Line;
}

export default function BoardView({
  initialLine, annotationsFor, mainLineLabel = 'the line', initialPly = 0, sideExtra,
  sidePlacement = 'above', initialOrientation = 'white', coachChat, coachInfo, marks, jumpTo, onCursor,
}: Props) {
  const [line, setLine] = useState<Line>(initialLine);
  const [cursor, setCursor] = useState<Cursor>({ inExploration: false, ply: initialPly });
  const [orientation, setOrientation] = useState<'white' | 'black'>(initialOrientation);
  const [showBestMove, setShowBestMove] = useState(false);

  useEffect(() => {
    setLine(initialLine);
    setCursor({ inExploration: false, ply: initialPly });
    setOrientation(initialOrientation);
  }, [initialLine, initialPly, initialOrientation]);

  useEffect(() => {
    if (jumpTo) setCursor({ inExploration: false, ply: jumpTo.ply });
  }, [jumpTo]);
  useEffect(() => {
    onCursor?.(cursor);
  }, [cursor, onCursor]);

  const fen = fenAt(line, cursor);
  const last = lastMoveAt(line, cursor);
  const evaluation = useEvaluation(fen);

  const go = useCallback((delta: number) => setCursor((c) => step(line, c, delta)), [line]);
  const toStart = useCallback(() => setCursor({ inExploration: false, ply: 0 }), []);
  const toEnd = useCallback(() => setCursor((c) => ({ ...c, ply: branchLength(line, c) })), [line]);
  const flip = useCallback(() => setOrientation((o) => (o === 'white' ? 'black' : 'white')), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowUp' || e.key === 'Home') toStart();
      else if (e.key === 'ArrowDown' || e.key === 'End') toEnd();
      else if (e.key === 'f' || e.key === 'F') flip();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, toStart, toEnd, flip]);

  const onMove = useCallback(
    (from: string, to: string, promotion?: string) => {
      const res = playMove(line, cursor, { from, to, promotion });
      if (res) {
        setLine(res.line);
        setCursor(res.cursor);
      }
    },
    [line, cursor],
  );

  const returnToLine = () => {
    const res = backToMainLine(line);
    setLine(res.line);
    setCursor(res.cursor);
  };

  const played = movesUpTo(line, cursor);
  const history = [line.startFen, ...played.map((m) => m.fenAfter)];
  const extra = sideExtra?.({
    fen,
    history,
    cursor,
    line,
  });

  const annotations = !cursor.inExploration && annotationsFor ? annotationsFor(cursor) : {};
  const arrows = useMemo(() => {
    const list: Arrow[] = [...(annotations.arrows ?? [])];
    const best = evaluation?.fen === fen ? evaluation.pv[0] : undefined;
    if (showBestMove && best) list.push({ from: best.slice(0, 2), to: best.slice(2, 4), color: 'blue' });
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(annotations.arrows), showBestMove, evaluation, fen]);

  return (
    <div className="boardview">
      <EvalBar evaluation={evaluation} orientation={orientation} />
      <div className="board-col">
        <Board
          fen={fen}
          orientation={orientation}
          lastMove={last ? [last.from, last.to] : undefined}
          arrows={arrows}
          highlights={annotations.highlights}
          onMove={onMove}
        />
        <div className="controls">
          <button onClick={toStart} title="Start (Up arrow)">⏮</button>
          <button onClick={() => go(-1)} title="Back (Left arrow)">◀</button>
          <button onClick={() => go(1)} title="Forward (Right arrow)">▶</button>
          <button onClick={toEnd} title="End (Down arrow)">⏭</button>
          <button onClick={flip} title="Flip board (F)">⇅ Flip</button>
        </div>
      </div>
      <aside className="side">
        <CoachTabs
          chat={coachChat}
          label="Moves"
          getContext={() => ({ ...coachInfo?.(cursor), history, moves: played.map((m) => m.san) })}
        >
        <div className="engine-row">
          <span className="engine-label">
            Stockfish {evaluation && evaluation.depth > 0 ? `· depth ${evaluation.depth}` : ''}
          </span>
          <label className="toggle">
            <input type="checkbox" checked={showBestMove} onChange={(e) => setShowBestMove(e.target.checked)} />
            Show best move
          </label>
        </div>
        {sidePlacement === 'above' && extra}
        <MoveList line={line} cursor={cursor} onJump={setCursor} marks={marks} />
        {sidePlacement === 'below' && extra}
        {line.exploration && (
          <div className="explore-banner">
            <p>You're exploring your own moves.</p>
            <button className="primary" onClick={returnToLine}>Back to {mainLineLabel}</button>
          </div>
        )}
        <p className="hint">
          Drag a piece to try your own move. Arrow keys step through the moves; F flips the board.
        </p>
        </CoachTabs>
      </aside>
    </div>
  );
}

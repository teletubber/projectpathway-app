import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Board, { type Arrow } from '../board/Board';
import BoardView from '../board/BoardView';
import EvalBar from '../board/EvalBar';
import { PlayedMoves } from '../board/MoveList';
import type { PlayedMove } from '../board/gameTree';
import { useLookBack } from '../board/useLookBack';
import CoachTabs from '../coach/CoachPanel';
import { numbered } from '../coach/findMoves';
import { isTyping } from '../coach/isTyping';
import { useEvaluation } from '../engine/useEvaluation';
import { BoardStage } from '../trainer/Feedback';
import { isMate, play, type Result, type SolverPuzzle } from './solver';

const REPLY_MS = 600;
const PIECES: Record<string, string> = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight' };

interface Props {
  puzzle: SolverPuzzle;
  /** Above the moves: which puzzle this is. */
  header: ReactNode;
  /** The first hint, in words. The second one shows the piece. */
  hint: string;
  /** The opponent's last move, when the puzzle starts right after it. */
  last?: [string, string];
  /** Asked about a move that isn't the expected one: is it good as well? */
  accept?: (uci: string, fenAfter: string) => Promise<boolean>;
  /** Told once, when the first try is decided. */
  onResult: (result: Result) => void;
  /** Shown once the puzzle is solved. `other` is a different good move the player found. */
  explanation: (result: Result, other?: string) => ReactNode;
  nextLabel: string;
  onNext: () => void;
  onLeave: () => void;
}

/** The evaluation bar, hidden until the puzzle is solved. By itself, so it lets go of the engine while exploring. */
function PuzzleEval({ fen, orientation, done }: { fen: string; orientation: 'white' | 'black'; done: boolean }) {
  return <EvalBar evaluation={useEvaluation(fen, done)} orientation={orientation} hidden={!done} />;
}

/** One puzzle: the other side moves by itself, the player finds the moves. */
export default function PuzzleSolver({ puzzle, header, hint, last, accept, onResult, explanation, nextLabel, onNext, onLeave }: Props) {
  const [played, setPlayed] = useState<PlayedMove[]>([]);
  const [orientation, setOrientation] = useState(puzzle.side);
  const [resetKey, setResetKey] = useState(0);
  const [missed, setMissed] = useState(false);
  // Hints for the current move: 0 none, 1 in words, 2 the piece, 3 the move.
  const [help, setHelp] = useState({ at: 0, level: 0 });
  const [helped, setHelped] = useState(false);
  const [wrongAt, setWrongAt] = useState<{ at: number; san: string } | null>(null);
  /** A move being checked with Stockfish. */
  const [checking, setChecking] = useState<PlayedMove | null>(null);
  const [other, setOther] = useState<string>();
  const [exploring, setExploring] = useState(false);
  const told = useRef(false);
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  const ply = played.length;
  const setup = puzzle.setup ? 1 : 0;
  const step = ply - setup;
  const fenNow = ply ? played[ply - 1].fenAfter : puzzle.startFen;
  const done = other !== undefined || step >= puzzle.solution.length;
  const yourTurn = !done && step >= 0 && step % 2 === 0;
  const answer = yourTurn ? puzzle.solution[step] : undefined;
  const level = help.at === ply ? help.level : 0;
  const wrong = wrongAt?.at === ply ? wrongAt : null;
  const result: Result = missed ? 'wrong' : helped ? 'hint' : 'right';

  const tell = (r: Result) => {
    if (told.current) return;
    told.current = true;
    onResult(r);
  };

  const { shown, lookingBack, show } = useLookBack(ply);
  const lastMove = shown > 0 ? played[shown - 1] : undefined;
  const fen = checking ? checking.fenAfter : lastMove ? lastMove.fenAfter : puzzle.startFen;

  // The other side's moves.
  useEffect(() => {
    if (done || yourTurn) return;
    const uci = step < 0 ? puzzle.setup! : puzzle.solution[step];
    const t = setTimeout(() => {
      const m = play(fenNow, uci);
      if (m) setPlayed((ms) => [...ms, m]);
    }, REPLY_MS);
    return () => clearTimeout(t);
  }, [done, yourTurn, step, fenNow, puzzle]);

  useEffect(() => {
    if (done) tell(result);
    // `tell` only works once, so it doesn't matter that it is new on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, result]);

  const onMove = async (from: string, to: string, promotion?: string) => {
    if (!answer || checking) return;
    const uci = from + to + (promotion ?? '');
    const m = play(fenNow, uci);
    if (!m) return;
    if (uci === answer) {
      setPlayed((ms) => [...ms, m]);
      return;
    }
    let good = isMate(m.fenAfter);
    if (!good && accept) {
      setChecking(m);
      good = await accept(uci, m.fenAfter).catch(() => false);
      if (!open.current) return;
      setChecking(null);
    }
    if (good) {
      setPlayed((ms) => [...ms, m]);
      setOther(m.san);
      return;
    }
    setResetKey((k) => k + 1);
    setWrongAt({ at: ply, san: m.san });
    setMissed(true);
    tell('wrong');
  };

  const askHelp = () => {
    const next = Math.min(3, level + 1);
    setHelp({ at: ply, level: next });
    if (next === 3) {
      setMissed(true);
      tell('wrong');
    } else setHelped(true);
  };

  const flip = () => setOrientation((o) => (o === 'white' ? 'black' : 'white'));
  useEffect(() => {
    if (exploring) return;
    const onKey = (e: KeyboardEvent) => {
      // Enter on a button already presses that button.
      if (isTyping(e) || (e.key === 'Enter' && e.target instanceof HTMLButtonElement)) return;
      if (e.key === 'f' || e.key === 'F') flip();
      else if (e.key === 'ArrowLeft') show(Math.max(0, shown - 1));
      else if (e.key === 'ArrowRight') show(Math.min(ply, shown + 1));
      else if (e.key === 'Enter' && done) onNext();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const line = useMemo(() => ({ startFen: puzzle.startFen, main: played, exploration: null }), [puzzle, played]);
  const history = useCallback(() => [puzzle.startFen, ...played.map((m) => m.fenAfter)], [puzzle, played]);

  if (exploring) {
    return (
      <BoardView
        initialLine={line}
        initialPly={setup}
        initialOrientation={orientation}
        mainLineLabel="the puzzle"
        coachChat={`puzzle/${puzzle.key}`}
        coachInfo={() => ({ side: puzzle.side })}
        sideExtra={() => (
          <div className="move-card">
            <p>Try any move for either side to see what happens.</p>
            <button className="link" onClick={() => setExploring(false)}>← Back to the puzzle</button>
          </div>
        )}
      />
    );
  }

  const answerMove = answer ? play(fenNow, answer) : null;
  const arrows: Arrow[] = level === 3 && answer && !lookingBack ? [{ from: answer.slice(0, 2), to: answer.slice(2, 4), color: 'blue' }] : [];
  const highlights = level === 2 && answer && !lookingBack ? { [answer.slice(0, 2)]: 'yellow' as const } : undefined;
  const sideName = puzzle.side === 'white' ? 'White' : 'Black';
  const pieceName = answerMove ? (PIECES[answerMove.san[0]] ?? (answerMove.san.startsWith('O') ? 'king' : 'pawn')) : '';

  return (
    <div className="boardview" data-puzzle={puzzle.key} data-step={step} data-done={done}>
      <PuzzleEval fen={fen} orientation={orientation} done={done} />
      <div className="board-col">
        <BoardStage burst={0}>
          <Board
            fen={fen}
            orientation={orientation}
            lastMove={checking ? [checking.from, checking.to] : lastMove ? [lastMove.from, lastMove.to] : last}
            arrows={arrows}
            highlights={highlights}
            onMove={yourTurn && !lookingBack && !checking ? onMove : undefined}
            resetKey={resetKey}
            premoveColor={lookingBack || done || checking ? undefined : puzzle.side}
          />
        </BoardStage>
        <div className="controls">
          <button onClick={flip} title="Flip board (F)">⇅ Flip</button>
          <button onClick={onLeave}>Back to Puzzles</button>
        </div>
      </div>
      <aside className="side puzzle-side">
        <CoachTabs
          chat={`puzzle/${puzzle.key}`}
          label="Puzzle"
          quiz={!done}
          getContext={() => ({ history: history(), moves: played.map((m) => m.san), side: puzzle.side, quiz: !done })}
        >
          <div className="practice-head">{header}</div>
          {ply > 0 && <PlayedMoves moves={played} shown={shown} onShow={show} startFen={puzzle.startFen} />}
          {lookingBack && <button className="link look-back" onClick={() => show(ply)}>Back to the current position →</button>}

          {checking && <div className="prompt-card waiting">Checking {numbered(fenNow, checking.san)} with Stockfish…</div>}
          {!done && !yourTurn && <div className="prompt-card waiting">Your opponent is moving…</div>}
          {yourTurn && !checking && (
            <div className={`prompt-card${wrong ? ' wrong' : ''}`} role="status">
              <div className="prompt-head">
                {wrong ? `${wrong.san} isn't it. Try again.` : step > 0 ? 'Good! Keep going.' : `You play ${sideName}. Find the best move.`}
              </div>
              {level >= 1 && <p className="hint-text">💡 {hint}</p>}
              {level === 2 && <p className="hint-text">Look at your {pieceName} on {answer!.slice(0, 2)}.</p>}
              {level === 3 && answerMove && <p className="hint-text">The move is {numbered(fenNow, answerMove.san)}. Play it to carry on.</p>}
              {level < 3 && (
                <div className="prompt-actions">
                  <button className="link" onClick={askHelp}>{['Hint', 'Another hint', 'Show me the move'][level]}</button>
                </div>
              )}
            </div>
          )}
          {done && (
            <div className="move-card end-card">
              <div className={`verdict ${missed ? 'missed-text' : 'solved-text'}`} role="status">
                {missed ? 'Finished, but not on the first try' : helped ? 'Solved with a hint' : 'Solved!'}
              </div>
              {explanation(result, other)}
              <div className="end-actions">
                <button className="primary" onClick={onNext}>{nextLabel}</button>
                <button className="link" onClick={() => setExploring(true)}>Explore this position</button>
              </div>
            </div>
          )}
        </CoachTabs>
      </aside>
    </div>
  );
}

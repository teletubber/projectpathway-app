import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Board, { type Arrow } from '../board/Board';
import EvalBar from '../board/EvalBar';
import { PlayedMoves } from '../board/MoveList';
import { useLookBack } from '../board/useLookBack';
import { useEvaluation } from '../engine/useEvaluation';
import type { Course, CourseLine, Verdict } from '../courses/types';
import { lineStart, moveLabel, resolveLine } from '../courses/validate';
import { lineRecord, recordLine, updateProgress, useProgress } from '../practice/progress';
import CoachTabs from '../coach/CoachPanel';
import { courseInfo } from '../coach/courseInfo';
import { isTyping } from '../coach/isTyping';
import { BoardStage, LineProgress, PerfectBoxes } from './Feedback';

const VERDICT_LABEL: Record<Verdict, string> = {
  'good-for-us': 'Good for us',
  equal: 'About equal',
  playable: 'Risky, but playable at club level',
  'bad-for-us': 'Bad for us: avoid this',
};

const OPPONENT_DELAY_MS = 700;
const HINTS_KEY = 'pathway.showHints';

interface Props {
  course: Course;
  line: CourseLine;
}

/**
 * Plays through a course line: the course makes the opponent's moves, the
 * player finds their own. In "traps to avoid" the player just watches.
 */
export default function LineTrainer({ course, line }: Props) {
  const moves = useMemo(() => resolveLine(course, line), [course, line]);
  const start = lineStart(line);
  const watchOnly = line.kind === 'trap' && line.trapFor === 'them';

  const [ply, setPly] = useState(0);
  const [wrongTries, setWrongTries] = useState(0);
  const [showAnswer, setShowAnswer] = useState(false);
  const [resetKey, setResetKey] = useState(0);
  const [orientation, setOrientation] = useState<'white' | 'black'>(course.side);
  const [showHints, setShowHints] = useState(() => localStorage.getItem(HINTS_KEY) !== 'off');

  useEffect(() => localStorage.setItem(HINTS_KEY, showHints ? 'on' : 'off'), [showHints]);

  // A Perfect: the line played to the end with no wrong move and without
  // asking to be shown a move (hints are fine).
  const [clean, setClean] = useState(true);
  const [burst, setBurst] = useState(0);
  const recorded = useRef(false);
  const record = lineRecord(useProgress(), course.id, line.id);

  const done = ply >= moves.length;
  const next = done ? undefined : moves[ply];
  const yourTurn = !!next && next.ours && !watchOnly;
  // Until the player finds the move (or asks to see it), the coach mustn't give it away.
  const quiz = !!next && !watchOnly && !(next.ours && showAnswer);
  // The board normally shows the latest move; clicking an earlier one looks back at it.
  const { shown, lookingBack, show } = useLookBack(ply);
  const fen = shown > 0 ? moves[shown - 1].fenAfter : start;
  const evaluation = useEvaluation(fen);

  // The course plays the opponent's moves by itself, after a short pause.
  useEffect(() => {
    if (!next || next.ours || watchOnly) return;
    const t = setTimeout(() => setPly((p) => p + 1), ply === 0 ? 400 : OPPONENT_DELAY_MS);
    return () => clearTimeout(t);
  }, [next, ply, watchOnly]);

  const restart = useCallback(() => {
    setPly(0);
    setWrongTries(0);
    setShowAnswer(false);
    setClean(true);
    recorded.current = false;
  }, []);

  // Record the line once it's played to the end.
  useEffect(() => {
    if (!done || recorded.current || moves.length === 0) return;
    recorded.current = true;
    const perfect = clean && !watchOnly;
    updateProgress((p) => recordLine(p, course, line.id, perfect));
    if (perfect) setBurst((b) => b + 1);
  }, [done, clean, watchOnly, course, line.id, moves.length]);

  // The last of our moves already played (or -1).
  const lastOurs = (upTo: number) => {
    for (let p = upTo - 1; p >= 0; p--) if (moves[p].ours) return p;
    return -1;
  };

  // Back one move when watching; otherwise back to our previous decision.
  const takeBack = useCallback(() => {
    if (ply === 0) return;
    setPly(watchOnly ? ply - 1 : Math.max(0, lastOurs(ply)));
    setWrongTries(0);
    setShowAnswer(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ply, moves, watchOnly]);

  const onMove = useCallback(
    (from: string, to: string) => {
      if (!next) return;
      if (from === next.from && to === next.to) {
        setPly((p) => p + 1);
        setWrongTries(0);
        setShowAnswer(false);
      } else {
        setWrongTries((n) => n + 1);
        setResetKey((k) => k + 1);
        setClean(false);
      }
    },
    [next],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e)) return;
      if (e.key === 'ArrowRight' && watchOnly && !done) setPly((p) => p + 1);
      else if (e.key === 'ArrowLeft') takeBack();
      else if (e.key === 'f' || e.key === 'F') setOrientation((o) => (o === 'white' ? 'black' : 'white'));
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [watchOnly, done, takeBack]);

  // Arrows: the ideas behind the last move, plus the answer if asked for.
  const last = shown > 0 ? moves[shown - 1] : undefined;
  const arrows: Arrow[] = [...(last?.arrows ?? [])];
  if (showAnswer && next && !lookingBack) arrows.push({ from: next.from, to: next.to, color: 'blue' });
  useEffect(() => {
    if (showAnswer) setClean(false);
  }, [showAnswer]);

  // Explanations of what happened since the player's last decision.
  const from = watchOnly ? ply - 1 : Math.max(0, lastOurs(ply));
  const recent = ply > 0 ? moves.slice(from, ply).map((m, i) => ({ m, i: from + i })) : [];

  return (
    <div className="boardview">
      <EvalBar evaluation={evaluation} orientation={orientation} />
      <div className="board-col">
        <LineProgress ply={ply} total={moves.length} />
        <BoardStage burst={burst}>
          <Board
            fen={fen}
            orientation={orientation}
            lastMove={last ? [last.from, last.to] : undefined}
            arrows={arrows}
            highlights={last?.highlights}
            onMove={yourTurn && !lookingBack ? onMove : undefined}
            resetKey={resetKey}
            premoveColor={watchOnly || lookingBack ? undefined : course.side}
          />
        </BoardStage>
        <div className="controls">
          <button onClick={restart} title="Start the line again">⟲ Restart</button>
          <button onClick={takeBack} disabled={ply === 0} title="Take back (Left arrow)">◀ Back</button>
          {watchOnly && (
            <button onClick={() => setPly((p) => p + 1)} disabled={done} title="Next move (Right arrow)">Next ▶</button>
          )}
          <button onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))} title="Flip board (F)">⇅ Flip</button>
        </div>
      </div>
      <aside className="side">
        <CoachTabs
          chat={`${course.id}/${line.id}`}
          quiz={quiz}
          getContext={() => ({
            ...courseInfo(course, line, moves, ply),
            history: [start, ...moves.slice(0, ply).map((m) => m.fenAfter)],
            moves: moves.slice(0, ply).map((m) => m.san),
            quiz,
          })}
        >
        <div className="engine-row">
          <span className="engine-label">
            Stockfish {evaluation && evaluation.depth > 0 ? `· depth ${evaluation.depth}` : ''}
          </span>
          {!watchOnly && (
            <label className="toggle">
              <input type="checkbox" checked={showHints} onChange={(e) => setShowHints(e.target.checked)} />
              Show hints
            </label>
          )}
        </div>

        <PlayedMoves moves={moves.slice(0, ply)} startFen={start} shown={shown} onShow={show} />
        {lookingBack && <button className="link look-back" onClick={() => show(ply)}>Back to the current position →</button>}

        <div className="trainer-feed">
          {ply === 0 && (
            <div className="move-card">
              <div className="move-card-head">{line.title}</div>
              <p>{line.intro ?? ''}</p>
              <p className="muted small">
                {watchOnly
                  ? 'Watch how this trap works: press Next (or →) to see each move.'
                  : `You play ${course.side === 'white' ? 'White' : 'Black'}. Make your moves on the board; the course plays your opponent's moves.`}
              </p>
            </div>
          )}
          {recent.map(({ m, i }) => (
            <div key={i} className={`move-card${m.ours ? '' : ' theirs-card'}`}>
              <div className="move-card-head">
                <span className="move-card-move">{moveLabel(i, m.san, start)}</span>
                <span className={`who ${m.ours ? 'ours' : 'theirs'}`}>{m.ours ? (watchOnly ? 'Our move' : 'Your move') : 'Their move'}</span>
                {m.mistake && <span className="who mistake">The mistake</span>}
              </div>
              <p>{m.text}</p>
            </div>
          ))}
        </div>

        {yourTurn && (
          <div className={`prompt-card${wrongTries ? ' wrong' : ''}`}>
            <div className="prompt-head">
              {wrongTries ? 'Not the course move. Try again.' : 'Your move'}
            </div>
            {showHints && next.hint && <p className="hint-text">💡 {next.hint}</p>}
            {!showHints && !wrongTries && <p className="muted small">Hints are off. Find the move yourself!</p>}
            <div className="prompt-actions">
              {!showHints && next.hint && (
                <button className="link" onClick={() => setShowHints(true)}>Show hint</button>
              )}
              <button className="link" onClick={() => setShowAnswer(true)} disabled={showAnswer}>
                {showAnswer ? 'The blue arrow shows the move' : 'Show me the move'}
              </button>
            </div>
          </div>
        )}
        {!yourTurn && !done && !watchOnly && <div className="prompt-card waiting">Your opponent is thinking…</div>}

        {done && (
          <div className="move-card end-card">
            <div className="verdict">{VERDICT_LABEL[line.verdict]}</div>
            <div className="plan"><strong>Our plan:</strong> {line.plans.us}</div>
            <div className="plan"><strong>Their plan:</strong> {line.plans.them}</div>
            <button className="primary" onClick={restart}>Play this line again</button>
          </div>
        )}
        {!watchOnly && <PerfectBoxes perfects={record?.perfects ?? 0} />}
        </CoachTabs>
      </aside>
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { BoardStage, LineProgress, PerfectBoxes } from '../trainer/Feedback';
import CoachTabs from '../coach/CoachPanel';
import { courseInfo } from '../coach/courseInfo';
import { isTyping } from '../coach/isTyping';
import Board, { type Arrow } from '../board/Board';
import EvalBar from '../board/EvalBar';
import { PlayedMoves } from '../board/MoveList';
import { useLookBack } from '../board/useLookBack';
import { lineStart, moveLabel, START_FEN } from '../courses/validate';
import { useEvaluation } from '../engine/useEvaluation';
import { useSettings } from '../settings/settings';
import { cardKey, getProgress, grade, lineRecord, recordLine, streakOf, useProgress, resolved, today, updateProgress, type Result } from './progress';
import { hasWork, type SessionItem } from './session';

const OPPONENT_DELAY_MS = 700;
const KNOWN_DELAY_MS = 450;

interface Missed {
  title: string;
  label: string;
}

interface Props {
  items: SessionItem[];
  /** Ask every position, even ones not due yet ("practice anyway"). */
  everything: boolean;
  onFinish: () => void;
}

/**
 * One practice sitting: the app plays the opponent, the player finds the
 * course moves. Positions not due yet are played automatically. A miss
 * shows the right move and its explanation, and the line comes back at the
 * end of the sitting.
 */
export default function PracticeSession({ items, everything, onFinish }: Props) {
  const showStreak = useSettings().streak;
  const [queue, setQueue] = useState(items);
  const [index, setIndex] = useState(0);
  const [ply, setPly] = useState(0);
  // Where the player missed or asked for a hint ("line:ply"), so it resets on the next move.
  const [failedAt, setFailedAt] = useState('');
  const [hintAt, setHintAt] = useState('');
  const [resetKey, setResetKey] = useState(0);
  const [lineScore, setLineScore] = useState({ asked: 0, right: 0, wrong: 0 });
  const [burst, setBurst] = useState(0);
  const [recordedLine, setRecordedLine] = useState(-1);
  const progress = useProgress();
  const [total, setTotal] = useState({ asked: 0, right: 0, lines: 0 });
  const [missed, setMissed] = useState<Missed[]>([]);
  const [requeued, setRequeued] = useState<Set<string>>(() => new Set());
  const [orientation, setOrientation] = useState<'white' | 'black'>(items[0]?.course.side ?? 'white');

  const item = queue[index] as SessionItem | undefined;
  const moves = useMemo(() => (item ? resolved(item.course, item.line) : []), [item]);
  const start = item ? lineStart(item.line) : START_FEN;
  const lineDone = !!item && ply >= moves.length;
  const next = item && !lineDone ? moves[ply] : undefined;
  const { shown, lookingBack, show } = useLookBack(ply, index);
  const fen = shown > 0 && moves[shown - 1] ? moves[shown - 1].fenAfter : start;
  const evaluation = useEvaluation(fen);
  const lineId = item ? `${item.course.id}/${item.line.id}` : '';
  const here = `${index}:${ply}`;
  const failedHere = failedAt === here;
  const hintShown = hintAt === here;

  // Skip lines that have nothing left to ask (their positions were covered
  // by an earlier line in this sitting).
  useEffect(() => {
    if (!item || everything || ply !== 0) return;
    if (!hasWork(item, getProgress(), today())) setIndex((i) => i + 1);
  }, [item, everything, ply]);

  // On each of our moves, decide whether to ask (new or due) or play it for
  // the player. Decided once per position, not again after answering.
  const ask = useMemo(() => {
    if (!item || !next || !next.ours) return false;
    const card = getProgress().cards[cardKey(item.course, next)];
    return everything || !card || card.due <= today();
  }, [item, next, everything]);

  // The app plays the opponent's moves, and our moves that aren't due yet.
  useEffect(() => {
    if (!next) return;
    if (next.ours && ask) return;
    const delay = next.ours ? KNOWN_DELAY_MS : ply === 0 ? 400 : OPPONENT_DELAY_MS;
    const t = setTimeout(() => setPly((p) => p + 1), delay);
    return () => clearTimeout(t);
  }, [next, ask, ply]);

  // A line played to the end counts toward the streak and stats; with no
  // wrong move it is a Perfect. Lines where nothing was asked don't count.
  useEffect(() => {
    if (!item || !lineDone || recordedLine === index || lineScore.asked === 0) return;
    setRecordedLine(index);
    const perfect = lineScore.wrong === 0;
    updateProgress((p) => recordLine(p, item.course, item.line.id, perfect));
    if (perfect) setBurst((b) => b + 1);
  }, [item, lineDone, recordedLine, index, lineScore]);

  const record = (result: Result) => {
    if (!item || !next) return;
    updateProgress((p) => grade(p, item.course.id, cardKey(item.course, next), result));
  };

  const onMove = (from: string, to: string) => {
    if (!item || !next) return;
    const right = from === next.from && to === next.to;
    if (right) {
      if (!failedHere) {
        record(hintShown ? 'hint' : 'right');
        const gotIt = hintShown ? 0 : 1;
        setLineScore((s) => ({ ...s, asked: s.asked + 1, right: s.right + gotIt }));
        setTotal((s) => ({ ...s, asked: s.asked + 1, right: s.right + gotIt }));
      }
      setPly((p) => p + 1);
      return;
    }
    setResetKey((k) => k + 1);
    if (failedHere) return;
    setFailedAt(here);
    record('wrong');
    setLineScore((s) => ({ ...s, asked: s.asked + 1, wrong: s.wrong + 1 }));
    setTotal((s) => ({ ...s, asked: s.asked + 1 }));
    setMissed((m) => [...m, { title: item.line.title, label: moveLabel(ply, next.san, start) }]);
    // The line comes back once at the end of the sitting.
    if (!requeued.has(lineId)) {
      setRequeued((r) => new Set(r).add(lineId));
      setQueue((q) => [...q, item]);
    }
  };

  const nextLine = () => {
    setTotal((s) => ({ ...s, lines: s.lines + 1 }));
    setIndex((i) => i + 1);
    setPly(0);
    setLineScore({ asked: 0, right: 0, wrong: 0 });
    const following = queue[index + 1];
    if (following) setOrientation(following.course.side);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e)) return;
      if (e.key === 'f' || e.key === 'F') setOrientation((o) => (o === 'white' ? 'black' : 'white'));
      else if (e.key === 'Enter' && lineDone) nextLine();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ---------- the end of the sitting ----------
  if (!item) {
    const p = getProgress();
    const day = today();
    const courseIds = new Set(items.map((i) => i.course.id));
    let dueNow = 0;
    for (const [k, c] of Object.entries(p.cards)) {
      if (courseIds.has(k.split('|')[0]) && c.due <= day) dueNow++;
    }
    const streak = streakOf(p);
    const pct = total.asked ? Math.round((100 * total.right) / total.asked) : 0;
    return (
      <div className="practice-summary">
        <h2>Practice done!</h2>
        {total.asked === 0 ? (
          <p>Nothing needed practice right now.</p>
        ) : (
          <p className="big-number">
            {total.right} of {total.asked} positions right first time <span className="muted">({pct}%)</span>
          </p>
        )}
        {missed.length > 0 && (
          <>
            <h3>Moves to look at again</h3>
            <ul className="missed-list">
              {missed.map((m, i) => (
                <li key={i}>
                  <strong>{m.label}</strong> <span className="muted">in {m.title}</span>
                </li>
              ))}
            </ul>
            <p className="muted small">These come back soon, then less often as you get them right.</p>
          </>
        )}
        {dueNow > 0 && (
          <p>
            <strong>{dueNow} position{dueNow === 1 ? '' : 's'}</strong> still to practice.
          </p>
        )}
        {showStreak && streak.today && (
          <p className="streak-note">
            🔥 {streak.count === 1 ? 'Your streak has started: 1 day.' : `Your streak: ${streak.count} days in a row!`}
          </p>
        )}
        <button className="primary big" onClick={onFinish}>Back to practice</button>
      </div>
    );
  }

  // ---------- a line in progress ----------
  const last = shown > 0 ? moves[shown - 1] : undefined;
  const lastTheirs = [...moves.slice(0, ply)].reverse().find((m) => !m.ours);
  const arrows: Arrow[] = failedHere && next && !lookingBack ? [{ from: next.from, to: next.to, color: 'blue' }] : [];
  const yourTurn = !!next && next.ours && ask;
  // Until the move is found (or shown after a miss), the coach mustn't give it away.
  const quiz = !!next && !(next.ours && failedHere);

  return (
    <div className="boardview" data-line={lineId} data-ply={ply}>
      <EvalBar evaluation={evaluation} orientation={orientation} />
      <div className="board-col">
        <LineProgress ply={ply} total={moves.length} />
        <BoardStage burst={burst}>
          <Board
            fen={fen}
            orientation={orientation}
            lastMove={last ? [last.from, last.to] : undefined}
            arrows={arrows}
            onMove={yourTurn && !lookingBack ? onMove : undefined}
            resetKey={resetKey}
            premoveColor={lookingBack ? undefined : item.course.side}
          />
        </BoardStage>
        <div className="controls">
          <button onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))} title="Flip board (F)">⇅ Flip</button>
          <button onClick={() => {
            setIndex(queue.length);
            setPly(0);
          }} title="Stop and see your results">Finish now</button>
        </div>
      </div>
      <aside className="side">
        <CoachTabs
          chat={`practice/${lineId}`}
          label="Practice"
          quiz={quiz}
          getContext={() => ({
            ...courseInfo(item.course, item.line, moves, ply),
            history: [start, ...moves.slice(0, ply).map((m) => m.fenAfter)],
            moves: moves.slice(0, ply).map((m) => m.san),
            quiz,
          })}
        >
        <div className="practice-head">
          <div className="muted small">
            Line {Math.min(index + 1, queue.length)} of {queue.length} · {item.course.title}
          </div>
          <div className="practice-title">{item.line.title}</div>
          <div className="muted small">
            {total.right} of {total.asked} right first time so far
          </div>
        </div>

        <PlayedMoves moves={moves.slice(0, ply)} startFen={start} shown={shown} onShow={show} />
        {lookingBack && <button className="link look-back" onClick={() => show(ply)}>Back to the current position →</button>}

        {lastTheirs && !lineDone && (
          <div className="move-card theirs-card">
            <div className="move-card-head">
              <span className="move-card-move">{moveLabel(moves.indexOf(lastTheirs), lastTheirs.san, start)}</span>
              <span className="who theirs">Their move</span>
            </div>
            <p>{lastTheirs.text}</p>
          </div>
        )}

        {yourTurn && !failedHere && (
          <div className="prompt-card">
            <div className="prompt-head">Your move: what does the course play here?</div>
            {hintShown && next.hint && <p className="hint-text">💡 {next.hint}</p>}
            {!hintShown && next.hint && (
              <div className="prompt-actions">
                <button className="link" onClick={() => setHintAt(here)}>Show hint</button>
                <span className="muted small">(it will come back sooner)</span>
              </div>
            )}
          </div>
        )}
        {yourTurn && failedHere && (
          <div className="prompt-card wrong">
            <div className="prompt-head">Not quite. The course move is {moveLabel(ply, next.san, start)}</div>
            <p>{next.text}</p>
            <p className="muted small">Play it on the board (blue arrow) to carry on. This line comes back at the end.</p>
          </div>
        )}
        {next && !yourTurn && (
          <div className="prompt-card waiting">
            {next.ours ? 'You know this one: playing it for you…' : 'Your opponent is thinking…'}
          </div>
        )}

        {lineDone && (
          <div className="move-card end-card">
            <div className="verdict">Line finished</div>
            {lineScore.asked > 0 ? (
              <p>
                {lineScore.right} of {lineScore.asked} right first time.
                {lineScore.right === lineScore.asked ? ' Well done!' : ''}
              </p>
            ) : (
              <p>Nothing new in this line today.</p>
            )}
            <div className="plan"><strong>Our plan from here:</strong> {item.line.plans.us}</div>
            <button className="primary" onClick={nextLine}>
              {index + 1 < queue.length ? 'Next line →' : 'See results'}
            </button>
          </div>
        )}
        <PerfectBoxes perfects={lineRecord(progress, item.course.id, item.line.id)?.perfects ?? 0} />
        </CoachTabs>
      </aside>
    </div>
  );
}

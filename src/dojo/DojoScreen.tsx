import { useEffect, useMemo, useRef, useState } from 'react';
import Board, { type Arrow } from '../board/Board';
import EvalBar from '../board/EvalBar';
import { PlayedMoves } from '../board/MoveList';
import { START_FEN } from '../board/gameTree';
import { useLookBack } from '../board/useLookBack';
import { isTyping } from '../coach/isTyping';
import type { ResolvedMove } from '../courses/validate';
import { useAllCourses } from '../custom/customCourses';
import { useEvaluation } from '../engine/useEvaluation';
import { getProgress, PERFECTS_FOR_MASTERY, updateProgress, useProgress } from '../practice/progress';
import { BoardStage } from '../trainer/Feedback';
import BeltIcon from './BeltIcon';
import { BELTS, beltDescription, beltParts, currentBelt, dojoStats, hasBelt, type Belt } from './belts';
import { botMove, finishedLines, isCourseMove, linesThrough, masteredLines, movesHere, recordBout, type DojoLine, type Side } from './dojo';

const BOT_DELAY_MS = 700;
const SIDE_KEY = 'pathway.dojoSide';

type SideChoice = Side | 'random';
const CHOICES: { id: SideChoice; name: string }[] = [
  { id: 'white', name: 'White' },
  { id: 'black', name: 'Black' },
  { id: 'random', name: 'Random' },
];

const moveLabel = (i: number, san: string) => `${Math.floor(i / 2) + 1}${i % 2 ? '...' : '.'} ${san}`;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The Dojo's front door: pick a side, see your belt, start a bout. */
export default function DojoScreen({ onBack }: { onBack: () => void }) {
  const progress = useProgress();
  const courses = useAllCourses();
  const [choice, setChoice] = useState<SideChoice>(() => {
    const saved = localStorage.getItem(SIDE_KEY);
    return saved === 'white' || saved === 'black' ? saved : 'random';
  });
  const [bout, setBout] = useState<{ side: Side; pool: DojoLine[]; key: number } | null>(null);

  const pools = { white: masteredLines(progress, courses, 'white'), black: masteredLines(progress, courses, 'black') };
  const total = pools.white.length + pools.black.length;
  const ready = choice === 'random' ? total > 0 : pools[choice].length > 0;

  const choose = (c: SideChoice) => {
    setChoice(c);
    localStorage.setItem(SIDE_KEY, c);
  };
  const start = () => {
    // Random only picks a side the player has something mastered for.
    const sides = (['white', 'black'] as const).filter((s) => pools[s].length > 0 && (choice === 'random' || choice === s));
    if (!sides.length) return;
    const side = sides[Math.floor(Math.random() * sides.length)];
    setBout((b) => ({ side, pool: pools[side], key: (b?.key ?? 0) + 1 }));
  };

  if (bout) {
    return (
      <div className="screen practice-screen">
        <Bout key={bout.key} side={bout.side} pool={bout.pool} onNext={start} onLeave={() => setBout(null)} />
      </div>
    );
  }

  const stats = dojoStats(progress, courses);
  const belt = currentBelt(progress, courses);
  const next = BELTS[belt ? BELTS.indexOf(belt) + 1 : 0] as Belt | undefined;

  return (
    <div className="screen practice-picker dojo-lobby">
      <button className="link dojo-back" onClick={onBack}>← Practice</button>
      <h2>The Dojo</h2>
      <p className="muted">
        Your opponent only plays lines you have mastered, but won't tell you which one. No hints, no evaluation,
        no coach. Finish a bout with no mistakes for a Perfect.
      </p>

      {total === 0 ? (
        <div className="practice-row">
          <div className="practice-row-main">
            <div className="practice-row-title">You haven't mastered a line yet</div>
            <div className="small muted">
              Get {PERFECTS_FOR_MASTERY} Perfects on any line, in its course or in Practice, and the Dojo opens.
            </div>
          </div>
        </div>
      ) : (
        <div className="practice-row all-row">
          <div className="practice-row-main">
            <div className="practice-row-title">Play as</div>
            <div className="segmented dojo-sides" role="group" aria-label="Play as">
              {CHOICES.map((c) => (
                <button key={c.id} className={choice === c.id ? 'on' : ''} aria-pressed={choice === c.id} onClick={() => choose(c.id)}>
                  {c.name}
                </button>
              ))}
            </div>
            <div className="small muted">
              {ready
                ? `Lines mastered: ${pools.white.length} as White, ${pools.black.length} as Black`
                : `You haven't mastered a line as ${choice === 'white' ? 'White' : 'Black'} yet. Pick the other side for now.`}
            </div>
          </div>
          <button className="primary big" onClick={start} disabled={!ready}>Start a bout</button>
        </div>
      )}

      <h3>{belt ? `Your belt: ${belt.title}` : 'Your belt: none yet'}</h3>
      {next ? (
        <div className="dojo-next">
          <BeltIcon belt={next} size={52} />
          <div className="achievement-text">
            <div className="achievement-title">Next: {next.title}</div>
            <div className="achievement-desc">{beltDescription(next)}</div>
            <PartBars parts={beltParts(next, stats)} />
          </div>
        </div>
      ) : (
        <p className="muted">You've reached the top. There is nothing left to teach you.</p>
      )}
      <div className="dojo-belts">
        {BELTS.map((b) => (
          <div key={b.id} className={`dojo-belt${hasBelt(progress, stats, b) ? ' got' : ''}`} title={beltDescription(b)}>
            <BeltIcon belt={b} size={44} />
            <span>{b.title}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** One progress bar per requirement. */
export function PartBars({ parts }: { parts: { label: string; have: number; goal: number }[] }) {
  return (
    <>
      {parts.map((x) => (
        <div key={x.label} className="achievement-bar" title={`${x.label}: ${x.have} of ${x.goal}`}>
          <div style={{ width: `${(100 * x.have) / x.goal}%` }} />
          <span>{x.label} {x.have} / {x.goal}</span>
        </div>
      ))}
    </>
  );
}

interface BoutProps {
  side: Side;
  pool: DojoLine[];
  onNext: () => void;
  onLeave: () => void;
}

/** One game against the bot. Nothing on the screen names the opening until it's over. */
function Bout({ side, pool, onNext, onLeave }: BoutProps) {
  const courses = useAllCourses();
  const [played, setPlayed] = useState<ResolvedMove[]>([]);
  const [orientation, setOrientation] = useState<Side>(side);
  const [resetKey, setResetKey] = useState(0);
  // What happened on this move so far, for the message under the moves.
  const [tries, setTries] = useState<{ ply: number; wrong: boolean; note: 'wrong' | 'not-mastered'; show: boolean } | null>(null);
  const [missed, setMissed] = useState<{ ply: number; label: string }[]>([]);
  const [burst, setBurst] = useState(0);
  const [newBelt, setNewBelt] = useState<Belt>();
  const recorded = useRef(false);

  const ply = played.length;
  const fenNow = ply ? played[ply - 1].fenAfter : START_FEN;
  const lines = useMemo(() => linesThrough(pool, fenNow, ply), [pool, fenNow, ply]);
  const over = lines.length === 0;
  const yourTurn = !over && (fenNow.split(' ')[1] === 'w' ? 'white' : 'black') === side;
  const answers = yourTurn ? movesHere(lines, ply) : [];
  const here = tries?.ply === ply ? tries : null;
  const finished = useMemo(() => (over ? finishedLines(pool, played) : []), [over, pool, played]);

  const { shown, lookingBack, show } = useLookBack(ply);
  const last = shown > 0 ? played[shown - 1] : undefined;
  const fen = last ? last.fenAfter : START_FEN;
  const evaluation = useEvaluation(fen, over);

  // The bot's move.
  useEffect(() => {
    if (over || yourTurn) return;
    const t = setTimeout(() => {
      const m = botMove(lines, ply, getProgress());
      setPlayed((ms) => [...ms, m]);
    }, ply === 0 ? 400 : BOT_DELAY_MS);
    return () => clearTimeout(t);
  }, [over, yourTurn, lines, ply]);

  // The end of the bout.
  useEffect(() => {
    if (!over || recorded.current) return;
    recorded.current = true;
    const perfect = missed.length === 0;
    const before = currentBelt(getProgress(), courses);
    updateProgress((p) => recordBout(p, finished, perfect));
    const after = currentBelt(getProgress(), courses);
    if (after && after !== before) setNewBelt(after);
    if (perfect) setBurst((b) => b + 1);
  }, [over, finished, missed, courses]);

  const onMove = (from: string, to: string) => {
    const right = answers.find((m) => m.from === from && m.to === to);
    if (right) {
      setPlayed((ms) => [...ms, right]);
      return;
    }
    setResetKey((k) => k + 1);
    if (isCourseMove(courses, side, fenNow, ply, from, to)) {
      setTries({ ply, wrong: !!here?.wrong, note: 'not-mastered', show: !!here?.show });
      return;
    }
    if (!here?.wrong) {
      setMissed((m) => [...m, { ply, label: answers.map((a) => moveLabel(ply, a.san)).join(' or ') }]);
    }
    setTries({ ply, wrong: true, note: 'wrong', show: !!here?.show });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e)) return;
      if (e.key === 'f' || e.key === 'F') setOrientation((o) => (o === 'white' ? 'black' : 'white'));
      else if (e.key === 'Enter' && over) onNext();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const arrows: Arrow[] = here?.show && !lookingBack ? answers.map((m) => ({ from: m.from, to: m.to, color: 'blue' })) : [];

  return (
    <div className="boardview" data-dojo-ply={ply} data-dojo-over={over}>
      <EvalBar evaluation={evaluation} orientation={orientation} hidden={!over} />
      <div className="board-col">
        <BoardStage burst={burst}>
          <Board
            fen={fen}
            orientation={orientation}
            lastMove={last ? [last.from, last.to] : undefined}
            arrows={arrows}
            onMove={yourTurn && !lookingBack ? onMove : undefined}
            resetKey={resetKey}
            premoveColor={lookingBack || over ? undefined : side}
          />
        </BoardStage>
        <div className="controls">
          <button onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))} title="Flip board (F)">⇅ Flip</button>
          <button onClick={onLeave} title={over ? undefined : "This bout won't count"}>Leave the Dojo</button>
        </div>
      </div>
      <aside className="side">
        <div className="practice-head">
          <div className="practice-title">The Dojo</div>
          <div className="muted small">You play {side === 'white' ? 'White' : 'Black'}. Every line here is one you've mastered.</div>
        </div>

        <PlayedMoves moves={played} shown={shown} onShow={show} />
        {lookingBack && <button className="link look-back" onClick={() => show(ply)}>Back to the current position →</button>}

        {yourTurn && (
          <div className={`prompt-card${here?.note === 'wrong' ? ' wrong' : ''}`}>
            <div className="prompt-head">
              {!here ? 'Your move' : here.note === 'wrong' ? 'Not the move. Try again.' : 'A course move, but not one you have mastered'}
            </div>
            {here?.note === 'not-mastered' && (
              <p>{here.wrong ? 'Find the move from a line you have mastered.' : 'That cost you nothing. Find the move from a line you have mastered.'}</p>
            )}
            {here?.note === 'wrong' && <p className="muted small">This bout can't be a Perfect anymore, but you can still finish it.</p>}
            {here?.wrong && (
              <div className="prompt-actions">
                <button className="link" onClick={() => setTries({ ...here, show: true })} disabled={here.show}>
                  {here.show ? `The blue arrow${answers.length > 1 ? 's show the moves' : ' shows the move'}` : 'Show me the move'}
                </button>
              </div>
            )}
          </div>
        )}
        {!yourTurn && !over && <div className="prompt-card waiting">Your opponent is thinking…</div>}

        {over && (
          <div className="trainer-feed dojo-result">
            {newBelt && (
              <div className="dojo-new-belt" role="status">
                <BeltIcon belt={newBelt} size={52} />
                <div>
                  <div className="small">You've earned</div>
                  <div className="practice-title">{newBelt.title}{newBelt.id === 'belt-ninja' ? '' : '!'}</div>
                </div>
              </div>
            )}
            <div className="move-card end-card">
              <div className="verdict">{missed.length ? `Bout finished with ${plural(missed.length, 'missed move')}` : 'Perfect bout!'}</div>
              {finished.length > 0 && (
                <>
                  <div>It was the <strong>{finished[0].course.title}</strong>: {finished[0].line.title}</div>
                  <div className="plan"><strong>Our plan from here:</strong> {finished[0].line.plans.us}</div>
                </>
              )}
              <button className="primary" onClick={onNext}>Next bout →</button>
            </div>
            {missed.map((m, i) => (
              <div key={i} className="move-card theirs-card">
                <div className="move-card-head">You missed {m.label}</div>
                <p>{played[m.ply].text}</p>
              </div>
            ))}
          </div>
        )}
      </aside>
    </div>
  );
}

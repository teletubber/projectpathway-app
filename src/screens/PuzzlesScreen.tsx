import { useCallback, useEffect, useState } from 'react';
import { addSavedMistakes, openGame, useSavedReviews } from '../analysis/analysisStore';
import { finished, whiteChances } from '../analysis/evals';
import { moveLabel } from '../analysis/explain';
import { Rich } from '../analysis/GameReview';
import { lineText, search } from '../coach/analysis';
import PuzzleSolver from '../puzzles/PuzzleSolver';
import { loadPuzzles, pickPuzzle, toSolver, type Puzzle } from '../puzzles/collection';
import { isDueMistake, isLearnedMistake, mistakeSolver, nudgeFor, type Mistake } from '../puzzles/mistakes';
import { getPuzzleProgress, recordMistake, recordPuzzle, removeMistake, usePuzzleProgress } from '../puzzles/puzzleStore';
import type { Result } from '../puzzles/solver';
import { knownThemes, THEME_GROUPS, themeById } from '../puzzles/themes';

type Level = 'easier' | 'mine' | 'harder';
const LEVELS: { id: Level; name: string; offset: number }[] = [
  { id: 'easier', name: 'Easier', offset: -200 },
  { id: 'mine', name: 'My level', offset: 0 },
  { id: 'harder', name: 'Harder', offset: 200 },
];
const LEVEL_KEY = 'pathway.puzzleLevel';

type Session = { kind: 'mixed' } | { kind: 'theme'; theme: string } | { kind: 'missed' } | { kind: 'mistakes'; ids: string[] };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The Puzzles tab: puzzles at the player's level, by theme, and from their own games. */
export default function PuzzlesScreen({ startMistakes, onAnalysis }: {
  /** Start with the player's own mistakes (from a game review). */
  startMistakes?: boolean;
  onAnalysis: () => void;
}) {
  const progress = usePuzzleProgress();
  const [level, setLevel] = useState<Level>(() => LEVELS.find((l) => l.id === localStorage.getItem(LEVEL_KEY))?.id ?? 'mine');
  const mistakeIds = (all: boolean) => {
    const list = getPuzzleProgress().mistakes;
    // The ones never found yet first, then the newest games.
    return list
      .filter((m) => all || isDueMistake(m))
      .sort((a, b) => a.box - b.box || (b.game.date ?? 0) - (a.game.date ?? 0) || a.ply - b.ply)
      .map((m) => m.id);
  };
  const [session, setSession] = useState<Session | null>(() => (startMistakes && mistakeIds(false).length ? { kind: 'mistakes', ids: mistakeIds(false) } : null));

  useEffect(() => {
    void addSavedMistakes();
  }, []);

  const leave = useCallback(() => setSession(null), []);
  if (session?.kind === 'mistakes') {
    return <div className="screen practice-screen"><MistakeSession ids={session.ids} onLeave={leave} onAnalysis={onAnalysis} /></div>;
  }
  if (session) {
    return (
      <div className="screen practice-screen">
        <PuzzleSession session={session} offset={LEVELS.find((l) => l.id === level)!.offset} onLeave={leave} />
      </div>
    );
  }

  const due = progress.mistakes.filter((m) => isDueMistake(m)).length;
  const learned = progress.mistakes.filter(isLearnedMistake).length;
  const tries = Object.values(progress.done);
  const solved = tries.filter((d) => d === 1).length;
  const missed = tries.length - solved;

  return (
    <div className="screen practice-picker puzzle-lobby">
      <h2>Puzzles</h2>
      <p className="muted">Positions from real games with one best move. Take your time: look at checks, captures and threats before you move.</p>

      <div className="practice-row all-row">
        <div className="practice-row-main">
          <div className="practice-row-title">Puzzles at your level</div>
          <div className="small muted">All kinds mixed. They get harder as you solve them, and easier when you miss.</div>
          <div className="segmented puzzle-level" role="group" aria-label="Difficulty">
            {LEVELS.map((l) => (
              <button
                key={l.id}
                className={level === l.id ? 'on' : ''}
                aria-pressed={level === l.id}
                onClick={() => {
                  setLevel(l.id);
                  localStorage.setItem(LEVEL_KEY, l.id);
                }}
              >
                {l.name}
              </button>
            ))}
          </div>
          <div className="small">
            <span className="puzzle-rating">{progress.rating}</span>
            your puzzle rating{solved > 0 && ` · ${plural(solved, 'puzzle')} solved`}
          </div>
        </div>
        <button className="primary big" onClick={() => setSession({ kind: 'mixed' })}>Solve puzzles</button>
      </div>

      <div className="practice-row">
        <div className="practice-row-main">
          <div className="practice-row-title">Your own mistakes</div>
          {progress.mistakes.length === 0 ? (
            <div className="small muted">
              Analyze one of your games in Analysis → My games. Every position where you went wrong becomes a puzzle here, and comes back until you find the better move.
            </div>
          ) : (
            <>
              <div className="small muted">Positions from your reviewed games where you went wrong. Find the better move this time.</div>
              <div className="small">
                {due > 0 ? <strong>{due} to practice</strong> : <span className="muted">All practiced for now</span>}
                <span className="muted"> · {learned} of {progress.mistakes.length} learned</span>
              </div>
            </>
          )}
        </div>
        {progress.mistakes.length === 0 ? (
          <button onClick={onAnalysis}>Go to Analysis</button>
        ) : due > 0 ? (
          <button className="primary big" onClick={() => setSession({ kind: 'mistakes', ids: mistakeIds(false) })}>Practice my mistakes</button>
        ) : (
          <button onClick={() => setSession({ kind: 'mistakes', ids: mistakeIds(true) })}>Practice anyway</button>
        )}
      </div>

      {missed > 0 && (
        <div className="practice-row">
          <div className="practice-row-main">
            <div className="practice-row-title">Puzzles you missed</div>
            <div className="small muted">{plural(missed, 'puzzle')} waiting for another try.</div>
          </div>
          <button onClick={() => setSession({ kind: 'missed' })}>Try again</button>
        </div>
      )}

      {THEME_GROUPS.map((g) => (
        <section key={g.name}>
          <h3>{g.name}</h3>
          <div className="puzzle-themes">
            {g.themes.map((t) => (
              <button key={t.id} className="puzzle-theme" onClick={() => setSession({ kind: 'theme', theme: t.id })}>
                <span className="puzzle-theme-name">
                  {t.name}
                  {progress.themes[t.id] ? <span className="muted small">{progress.themes[t.id]} solved</span> : null}
                </span>
                <span className="muted small">{t.text}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
      <p className="muted small">Puzzles come from the free Lichess puzzle collection.</p>
    </div>
  );
}

/** Puzzles from the collection, one after another until the player stops. */
function PuzzleSession({ session, offset, onLeave }: {
  session: Exclude<Session, { kind: 'mistakes' }>;
  offset: number;
  onLeave: () => void;
}) {
  const { rating } = usePuzzleProgress();
  const [all, setAll] = useState<Puzzle[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [current, setCurrent] = useState<{ puzzle: Puzzle; n: number } | null>(null);
  const [score, setScore] = useState({ solved: 0, tried: 0 });
  const [change, setChange] = useState(0);
  /** Missed puzzles already tried again in this sitting. */
  const [retried] = useState(() => new Set<string>());

  const next = useCallback((from: Puzzle[], last?: string) => {
    const now = getPuzzleProgress();
    const puzzle = session.kind === 'missed'
      ? from.find((p) => now.done[p.id] === 0 && !retried.has(p.id))
      : pickPuzzle(from, { rating: now.rating + offset, theme: session.kind === 'theme' ? session.theme : undefined, seen: now.done, last });
    if (!puzzle) return onLeave();
    retried.add(puzzle.id);
    setCurrent((c) => ({ puzzle, n: (c?.n ?? 0) + 1 }));
    setChange(0);
  }, [session, offset, retried, onLeave]);

  useEffect(() => {
    let open = true;
    loadPuzzles().then((list) => {
      if (!open) return;
      setAll(list);
      next(list);
    }, (err) => {
      console.error('Puzzles:', err);
      if (open) setFailed(true);
    });
    return () => {
      open = false;
    };
    // Only when the sitting starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (failed) return <div><p className="chat-error">The puzzles couldn't be opened.</p><button className="link" onClick={onLeave}>← Puzzles</button></div>;
  if (!all || !current) return <p className="muted">Getting the puzzles ready…</p>;

  const { puzzle, n } = current;
  const theme = session.kind === 'theme' ? themeById(session.theme) : undefined;
  const known = knownThemes(puzzle.themes);
  const title = theme?.name ?? (session.kind === 'missed' ? 'Puzzles you missed' : 'Puzzles at your level');
  return (
    <PuzzleSolver
      key={n}
      puzzle={toSolver(puzzle)}
      header={
        <>
          <div className="practice-title">{title}</div>
          <div className="muted small">
            {session.kind === 'mixed' && `Your rating ${rating} · `}{score.tried > 0 ? `${score.solved} of ${score.tried} solved this time` : theme ? theme.text : 'There is one best move'}
          </div>
        </>
      }
      hint={(theme ?? known[0])?.hint ?? 'Go through every check, then every capture, then every threat.'}
      onResult={(result: Result) => {
        const before = getPuzzleProgress().rating;
        recordPuzzle(puzzle, result, session.kind === 'mixed');
        setChange(getPuzzleProgress().rating - before);
        setScore((s) => ({ solved: s.solved + (result === 'wrong' ? 0 : 1), tried: s.tried + 1 }));
      }}
      explanation={(result) => (
        <>
          <p className="muted small">
            Puzzle rating {puzzle.rating}
            {change !== 0 && <> · yours is now <strong>{rating}</strong> ({change > 0 ? '+' : '−'}{Math.abs(change)})</>}
          </p>
          {known.slice(0, 3).map((t) => <p key={t.id}><strong>{t.name}.</strong> {t.text}</p>)}
          {result === 'wrong' && <p className="muted small">It's saved under "Puzzles you missed", so you can try it again later.</p>}
        </>
      )}
      nextLabel="Next puzzle →"
      onNext={() => next(all, puzzle.id)}
      onLeave={onLeave}
    />
  );
}

/** How far below the best move another move may be and still count (points of winning chances; 5 is an inaccuracy). */
const CLOSE_ENOUGH = 5;

/** Whether a move that isn't Stockfish's first choice is good too. */
async function goodToo(m: Mistake, uci: string, fenAfter: string): Promise<boolean> {
  if (uci.slice(0, 4) === m.played.uci) return false;
  const e = finished(fenAfter) ?? (await search(fenAfter))[0];
  if (!e) return false;
  const mine = m.game.me === 'white' ? 1 : -1;
  if (m.tag === 'mate-missed' && !((e.mate ?? 0) * mine > 0)) return false;
  const white = whiteChances(e);
  return m.chances - (mine === 1 ? white : 100 - white) < CLOSE_ENOUGH;
}

/** The player's own mistakes. A missed one comes back at the end, until it is found. */
function MistakeSession({ ids, onLeave, onAnalysis }: { ids: string[]; onLeave: () => void; onAnalysis: () => void }) {
  const { mistakes } = usePuzzleProgress();
  const reviews = useSavedReviews();
  const [queue, setQueue] = useState(ids);
  const [index, setIndex] = useState(0);
  const [found, setFound] = useState(0);
  const m = mistakes.find((x) => x.id === queue[index]);

  if (!m) {
    return (
      <div className="practice-summary">
        <h2>Mistakes practiced!</h2>
        <p className="big-number">You found {found} of {ids.length} on the first try.</p>
        <p className="muted">They come back later, less often each time you find the move.</p>
        <button className="primary big" onClick={onLeave}>Back to Puzzles</button>
      </div>
    );
  }

  const review = reviews.find((r) => r.game.id === m.game.id);
  const next = () => setIndex((i) => i + 1);
  return (
    <PuzzleSolver
      key={index}
      puzzle={mistakeSolver(m)}
      last={m.last}
      header={
        <>
          <div className="muted small">Your own mistakes · {index + 1} of {queue.length}</div>
          {/* A pasted game may have no names. */}
          <div className="practice-title">{/^(White|Black|\?)?$/.test(m.game.opponent) ? 'One of your games' : `Your game against ${m.game.opponent}`}</div>
          <div className="muted small">
            {m.game.date ? `${new Date(m.game.date).toLocaleDateString(undefined, { dateStyle: 'medium' })} · ` : ''}
            You played {moveLabel(m.ply, m.played.san)} here. Find something better.
          </div>
        </>
      }
      hint={nudgeFor(m)}
      accept={(uci, fenAfter) => goodToo(m, uci, fenAfter)}
      onResult={(result) => {
        recordMistake(m.id, result);
        if (result === 'wrong') setQueue((q) => [...q, m.id]);
        else if (result === 'right' && index < ids.length) setFound((f) => f + 1);
      }}
      explanation={(result, other) => (
        <>
          {other && <p><strong>{other}</strong> is a good move here too. Stockfish's first choice is {lineText(m.fen, [m.best])}.</p>}
          <p><Rich text={m.better} /></p>
          <p><strong>What went wrong with {moveLabel(m.ply, m.played.san)}:</strong> <Rich text={m.problem} /></p>
          {result === 'wrong' && <p className="muted small">It comes back at the end, so you can find it by yourself.</p>}
          <div className="end-actions">
            {review && (
              <button className="link" onClick={() => {
                void openGame(review.game);
                onAnalysis();
              }}>See the whole game</button>
            )}
            <button className="link" onClick={() => {
              removeMistake(m.id);
              setQueue((q) => q.filter((id, i) => i <= index || id !== m.id));
              next();
            }}>Don't ask this one again</button>
          </div>
        </>
      )}
      nextLabel={index + 1 < queue.length ? 'Next →' : 'Finish'}
      onNext={next}
      onLeave={onLeave}
    />
  );
}

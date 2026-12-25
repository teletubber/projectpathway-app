// Puzzles made from the player's own mistakes: positions from reviewed games
// where they went wrong. They come back, less and less often once solved.
import type { Tag } from '../analysis/explain';
import type { Review } from '../analysis/review';
import { addDays, INTERVALS, MAX_BOX, today } from '../practice/progress';
import type { Result, SolverPuzzle } from './solver';

export interface Mistake {
  /** "gameId#ply" */
  id: string;
  game: { id: string; opponent: string; me: 'white' | 'black'; date?: number };
  ply: number;
  /** The position where the player went wrong. */
  fen: string;
  /** The opponent's move just before it (from, to). */
  last?: [string, string];
  /** What the player did in the game. */
  played: { uci: string; san: string };
  /** Stockfish's best move. */
  best: string;
  /** The player's winning chances with the best move (0 to 100). */
  chances: number;
  tag: Tag;
  problem: string;
  better: string;
  box: number;
  /** Next time it is asked, YYYY-MM-DD. */
  due: string;
  right: number;
  wrong: number;
  /** Missed, and not found by themselves since. */
  lapsed?: boolean;
}

/** Solved this often in a row, it counts as learned. It still comes back now and then. */
export const LEARNED_BOX = 3;

/** The same position with the same side to move, whatever game it came from. */
export const positionKey = (fen: string) => fen.split(' ').slice(0, 4).join(' ');

/** The puzzles in one reviewed game. */
export function mistakesIn(review: Review, day = today()): Mistake[] {
  const { game } = review;
  return review.moves.flatMap((m) => {
    const best = review.evals[m.ply]?.pv[0];
    const missedMate = m.explanation?.tag === 'mate-missed';
    if (!m.mine || !m.explanation || !best || !(missedMate || m.judgment === 'mistake' || m.judgment === 'blunder')) return [];
    // The board always promotes to a queen, so another piece can't be the answer.
    if (best[4] && best[4] !== 'q') return [];
    const played = review.line.main[m.ply];
    const before = review.line.main[m.ply - 1];
    return [{
      id: `${game.id}#${m.ply}`,
      game: { id: game.id, opponent: game[game.me === 'white' ? 'black' : 'white'].name, me: game.me, date: game.date },
      ply: m.ply,
      fen: review.history[m.ply],
      last: before && ([before.from, before.to] as [string, string]),
      played: { uci: played.from + played.to, san: m.san },
      best,
      chances: m.before,
      tag: m.explanation.tag,
      problem: m.explanation.problem,
      better: m.explanation.better,
      box: 0, due: day, right: 0, wrong: 0,
    }];
  });
}

/** Adds new mistakes; a position that is already there (an opening played often) isn't added twice. */
export function mergeMistakes(have: Mistake[], found: Mistake[]): Mistake[] {
  const known = new Set(have.map((m) => positionKey(m.fen)));
  const out = [...have];
  for (const m of found) {
    const key = positionKey(m.fen);
    if (known.has(key)) continue;
    known.add(key);
    out.push(m);
  }
  return out;
}

/** The mistake after an answer. Wrong: again today. Hint: again tomorrow. Right: less and less often. */
export function gradeMistake(m: Mistake, result: Result, day = today()): Mistake {
  if (result === 'wrong') return { ...m, box: 0, due: day, wrong: m.wrong + 1, lapsed: true };
  if (result === 'hint') return { ...m, box: Math.min(m.box, 1), due: addDays(day, 1) };
  const box = Math.min(m.box + 1, MAX_BOX);
  return { ...m, box, due: addDays(day, INTERVALS[box]), right: m.right + 1, lapsed: false };
}

export const isDueMistake = (m: Mistake, day = today()) => m.due <= day;
export const isLearnedMistake = (m: Mistake) => m.box >= LEARNED_BOX;

export const mistakeSolver = (m: Mistake): SolverPuzzle => ({ key: m.id, startFen: m.fen, solution: [m.best], side: m.game.me });

const NUDGE: Record<Tag, string> = {
  hung: 'Before you move, check that the square you go to is safe.',
  left: 'One of your pieces is in danger. Deal with that first.',
  guard: 'One of your pieces is guarding something. Make sure it stays guarded.',
  fork: 'Your opponent is hoping for a double attack. Which move leaves them without one?',
  material: 'Ask what your opponent can take after your move.',
  'mate-allowed': 'Your king is in danger. Stop the checkmate.',
  'mate-missed': 'You have a forced checkmate. Go through every check.',
  'win-missed': 'There is something to win here. Look at checks, captures and attacks on bigger pieces.',
  development: 'Think of the opening principles: the center, new pieces, a safe king.',
  quiet: 'Nothing is hanging. Look for the move that makes your worst piece better, or stops their plan.',
};
export const nudgeFor = (m: Mistake) => NUDGE[m.tag] ?? NUDGE.quiet;

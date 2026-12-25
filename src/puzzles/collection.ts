// The puzzle collection: src/puzzles/puzzles.txt, made by
// scripts/build-puzzles.mjs from the Lichess puzzle database (CC0). It is
// only read when the player starts a puzzle, so the app starts as fast as before.
import type { SolverPuzzle } from './solver';

export interface Puzzle {
  id: string;
  /** The position before the other side's last move. */
  fen: string;
  /** That last move, then the solution, in UCI notation. */
  moves: string[];
  rating: number;
  themes: string[];
}

/** One puzzle per line: id|fen|moves|rating|themes. */
export function parsePuzzles(text: string): Puzzle[] {
  return text.split('\n').filter(Boolean).map((row) => {
    const [id, fen, moves, rating, themes] = row.split('|');
    return { id, fen, moves: moves.split(' '), rating: Number(rating), themes: themes.split(' ') };
  });
}

let loading: Promise<Puzzle[]> | null = null;
export function loadPuzzles(): Promise<Puzzle[]> {
  loading ??= import('./puzzles.txt?raw').then((m) => parsePuzzles(m.default));
  return loading;
}

export function toSolver(p: Puzzle): SolverPuzzle {
  return {
    key: p.id,
    startFen: p.fen,
    setup: p.moves[0],
    solution: p.moves.slice(1),
    // The other side moves first.
    side: p.fen.split(' ')[1] === 'w' ? 'black' : 'white',
  };
}

export interface Wanted {
  rating: number;
  theme?: string;
  /** Puzzles already tried. */
  seen: Record<string, 0 | 1>;
  /** The puzzle on the board. */
  last?: string;
}

/** A random puzzle close to the wanted rating, new ones first. */
export function pickPuzzle(all: Puzzle[], { rating, theme, seen, last }: Wanted, random = Math.random): Puzzle | undefined {
  const fits = all.filter((p) => p.id !== last && (!theme || p.themes.includes(theme)));
  const fresh = fits.filter((p) => !(p.id in seen));
  const pool = fresh.length ? fresh : fits;
  if (!pool.length) return undefined;
  const enough = Math.min(15, pool.length);
  for (let width = 60; ; width *= 1.5) {
    const near = pool.filter((p) => Math.abs(p.rating - rating) <= width);
    if (near.length >= enough) return near[Math.floor(random() * near.length)];
  }
}

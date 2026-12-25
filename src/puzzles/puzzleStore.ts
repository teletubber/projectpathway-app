// Everything saved about puzzles: puzzles.json in the app's data folder,
// backed up like the practice progress (electron/saves.cjs).
import type { Review } from '../analysis/review';
import { recordPracticeDay } from '../practice/progress';
import { fileStore } from '../settings/fileStore';
import type { Puzzle } from './collection';
import { gradeMistake, mergeMistakes, mistakesIn, type Mistake } from './mistakes';
import type { Result } from './solver';

export interface PuzzleProgress {
  rating: number;
  /** Mixed puzzles answered, which decides how fast the rating moves. */
  rated: number;
  /** Puzzles tried: 1 solved, 0 missed and waiting for another try. */
  done: Record<string, 0 | 1>;
  /** Solved per theme. */
  themes: Record<string, number>;
  mistakes: Mistake[];
  /** Games whose mistakes have been added. */
  games: string[];
}

/** A little above 800, because puzzle ratings run higher than game ratings. It adjusts quickly at first. */
export const START_RATING = 900;
const EMPTY: PuzzleProgress = { rating: START_RATING, rated: 0, done: {}, themes: {}, mistakes: [], games: [] };

const isObject = (v: unknown): v is Record<string, never> => !!v && typeof v === 'object' && !Array.isArray(v);
export function readPuzzleProgress(v: unknown): PuzzleProgress | null {
  if (!isObject(v)) return null;
  const p = v as unknown as Partial<PuzzleProgress>;
  return {
    rating: Number.isFinite(p.rating) ? p.rating! : START_RATING,
    rated: Number.isFinite(p.rated) ? p.rated! : 0,
    done: isObject(p.done) ? p.done : {},
    themes: isObject(p.themes) ? p.themes : {},
    mistakes: Array.isArray(p.mistakes) ? p.mistakes.filter((m) => m?.id && m.fen && m.best && m.game && m.played) : [],
    games: Array.isArray(p.games) ? p.games : [],
  };
}

const store = fileStore<PuzzleProgress>('puzzles', EMPTY, readPuzzleProgress);
export const usePuzzleProgress = store.use;
export const getPuzzleProgress = store.get;
const update = (change: Partial<PuzzleProgress>) => store.set({ ...store.get(), ...change });

/** The new rating after a puzzle (Elo): big steps for the first puzzles, small ones later. */
export function newRating(rating: number, rated: number, puzzle: number, solved: boolean): number {
  const expected = 1 / (1 + 10 ** ((puzzle - rating) / 400));
  const step = rated < 10 ? 80 : rated < 30 ? 40 : 20;
  return Math.max(400, Math.round(rating + step * ((solved ? 1 : 0) - expected)));
}

/** Records the first try at a puzzle. Only mixed puzzles change the rating: with a theme chosen, half the answer is known. */
export function recordPuzzle(p: Puzzle, result: Result, mixed: boolean) {
  const now = store.get();
  const before = now.done[p.id];
  const solved = result !== 'wrong';
  const themes = { ...now.themes };
  if (solved && before !== 1) for (const t of p.themes) themes[t] = (themes[t] ?? 0) + 1;
  const counts = mixed && before === undefined && result !== 'hint';
  update({
    done: { ...now.done, [p.id]: solved ? 1 : 0 },
    themes,
    ...(counts ? { rating: newRating(now.rating, now.rated, p.rating, solved), rated: now.rated + 1 } : {}),
  });
  recordPracticeDay();
}

export function recordMistake(id: string, result: Result) {
  update({ mistakes: store.get().mistakes.map((m) => (m.id === id ? gradeMistake(m, result) : m)) });
  recordPracticeDay();
}

export function removeMistake(id: string) {
  update({ mistakes: store.get().mistakes.filter((m) => m.id !== id) });
}

/** Turns the mistakes of a reviewed game into puzzles, once per game. */
export function addMistakes(review: Review) {
  const now = store.get();
  if (now.games.includes(review.game.id)) return;
  update({ mistakes: mergeMistakes(now.mistakes, mistakesIn(review)), games: [...now.games, review.game.id] });
}

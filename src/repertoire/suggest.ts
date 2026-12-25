// Suggests openings for My Repertoire: the ones the player already plays, or
// well-known ones that are easy to start with.
import type { Game } from '../analysis/games';
import type { Course } from '../courses/types';
import { playLine, START_FEN } from '../courses/validate';
import { slotOf, type Slot } from './plan';

/** Good first openings, the easiest to live with first. */
export const STARTERS: Record<Slot, { courseId: string; why: string }[]> = {
  white: [
    { courseId: 'italian-game', why: 'Natural moves and a quick attack. The classic first opening.' },
    { courseId: 'london-system', why: 'The same calm setup against almost everything, so there is little to memorize.' },
    { courseId: 'vienna-game', why: 'Sharper, with an early f4 attack.' },
  ],
  e4: [
    { courseId: 'caro-kann', why: 'Solid, with a sound pawn structure and few early traps to fear.' },
    { courseId: 'scandinavian-defense', why: 'You decide the opening on move one, so there is less to learn.' },
    { courseId: 'french-defense', why: 'A strong pawn chain and a clear plan of attacking the center.' },
  ],
  d4: [
    { courseId: 'queens-gambit-declined', why: 'Takes a share of the center and develops simply.' },
    { courseId: 'slav-defense', why: 'Solid, and keeps your light-squared bishop free.' },
    { courseId: 'kings-indian-defense', why: 'The same setup against most moves, then a kingside attack.' },
  ],
};

export interface FromGames {
  course: Course;
  games: number;
  won: number;
}

/** Fewer games than this could be chance. */
export const MIN_GAMES = 3;

const key = (fen: string) => fen.split(' ').slice(0, 4).join(' ');

/** The openings the player already gets in each slot, the most played first. */
export function suggestFromGames(
  games: Game[],
  courses: Course[],
  /** The positions that make it this opening; empty when the player isn't the one who chooses it. */
  stems: (course: Course) => { fen: string; plies: number }[],
): Record<Slot, FromGames[]> {
  const byPosition = new Map<string, { course: Course; plies: number }[]>();
  for (const course of courses) {
    if (!slotOf(course)) continue;
    for (const s of stems(course)) byPosition.set(key(s.fen), [...(byPosition.get(key(s.fen)) ?? []), { course, plies: s.plies }]);
  }
  const found: Record<Slot, Map<Course, FromGames>> = { white: new Map(), e4: new Map(), d4: new Map() };
  for (const g of games) {
    const slot = g.me === 'white' ? 'white' : g.moves[0];
    if (slot !== 'white' && slot !== 'e4' && slot !== 'd4') continue;
    const line = playLine({ moves: g.moves.slice(0, 16).map((san) => ({ san })) } as Parameters<typeof playLine>[0]);
    // The most exact name wins: Italian Game, not King's Knight Opening.
    let best: { course: Course; plies: number } | undefined;
    for (const fen of [START_FEN, ...line.map((m) => m.fenAfter)]) {
      for (const hit of byPosition.get(key(fen)) ?? []) {
        if (slotOf(hit.course) === slot && (!best || hit.plies > best.plies)) best = hit;
      }
    }
    if (!best) continue;
    const row = found[slot].get(best.course) ?? { course: best.course, games: 0, won: 0 };
    row.games++;
    if (g.winner === g.me) row.won++;
    found[slot].set(best.course, row);
  }
  const list = (slot: Slot) =>
    [...found[slot].values()].filter((r) => r.games >= MIN_GAMES).sort((a, b) => b.games - a.games || b.won - a.won).slice(0, 3);
  return { white: list('white'), e4: list('e4'), d4: list('d4') };
}

// The rules for solving a puzzle, without anything on the screen.
import { Chess, type Move } from 'chess.js';
import type { PlayedMove } from '../board/gameTree';

export interface SolverPuzzle {
  key: string;
  startFen: string;
  /** The other side's move that starts the puzzle, in UCI notation. */
  setup?: string;
  /** The player's move, the answer, the player's next move... */
  solution: string[];
  /** The player's side. */
  side: 'white' | 'black';
}

/** How the first try went. */
export type Result = 'right' | 'hint' | 'wrong';

export function play(fen: string, uci: string): PlayedMove | null {
  try {
    const m: Move = new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    return { san: m.san, from: m.from, to: m.to, fenAfter: m.after };
  } catch {
    return null;
  }
}

/** Every checkmate is a right answer, also when the solution has another one. */
export const isMate = (fen: string) => new Chess(fen).isCheckmate();

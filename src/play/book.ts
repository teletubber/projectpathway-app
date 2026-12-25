// Opening moves for the computer: moves that lead towards a named opening,
// the ones with the most named variations behind them most often.
import { openings } from '../library/openings';

let book: Map<string, Map<string, number>> | null = null;

function build() {
  const out = new Map<string, Map<string, number>>();
  for (const { moves } of openings) {
    let path = '';
    for (const san of moves) {
      const next = out.get(path) ?? new Map<string, number>();
      next.set(san, (next.get(san) ?? 0) + 1);
      out.set(path, next);
      path += `${san} `;
    }
  }
  return out;
}

/** Moves (in standard notation) that continue towards named openings, with how many lie behind each. */
export function bookMoves(played: string[]): Map<string, number> {
  book ??= build();
  return book.get(played.map((m) => `${m} `).join('')) ?? new Map();
}

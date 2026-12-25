// The moves shown beside the board: a main line (for example a course line)
// plus, optionally, one "exploration" branch the user played themselves.

import { Chess, type Move } from 'chess.js';

export interface PlayedMove {
  san: string;
  from: string;
  to: string;
  fenAfter: string;
}

export interface Line {
  startFen: string;
  main: PlayedMove[];
  /** The user's own moves, branching off after `fromPly` main-line moves. */
  exploration: { fromPly: number; moves: PlayedMove[] } | null;
}

/** Where we are: `ply` moves into the main line, or into the exploration. */
export interface Cursor {
  inExploration: boolean;
  ply: number;
}

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

function toPlayed(m: Move): PlayedMove {
  return { san: m.san, from: m.from, to: m.to, fenAfter: m.after };
}

/** Builds a line from moves like ["e4", "e5", "Nf3"]. */
export function lineFromSan(sans: string[], startFen = START_FEN): Line {
  const chess = new Chess(startFen);
  const main = sans.map((san) => toPlayed(chess.move(san)));
  return { startFen, main, exploration: null };
}

export function movesUpTo(line: Line, cursor: Cursor): PlayedMove[] {
  if (cursor.inExploration && line.exploration) {
    const { fromPly, moves } = line.exploration;
    return [...line.main.slice(0, fromPly), ...moves.slice(0, cursor.ply - fromPly)];
  }
  return line.main.slice(0, cursor.ply);
}

export function fenAt(line: Line, cursor: Cursor): string {
  const moves = movesUpTo(line, cursor);
  return moves.length ? moves[moves.length - 1].fenAfter : line.startFen;
}

export function lastMoveAt(line: Line, cursor: Cursor): PlayedMove | undefined {
  const moves = movesUpTo(line, cursor);
  return moves[moves.length - 1];
}

/** Total plies available in the branch the cursor is on. */
export function branchLength(line: Line, cursor: Cursor): number {
  if (cursor.inExploration && line.exploration) {
    return line.exploration.fromPly + line.exploration.moves.length;
  }
  return line.main.length;
}

/** Moves the cursor forward or back along its branch. */
export function step(line: Line, cursor: Cursor, delta: number): Cursor {
  const max = branchLength(line, cursor);
  const ply = Math.max(0, Math.min(max, cursor.ply + delta));
  if (cursor.inExploration && line.exploration && ply <= line.exploration.fromPly) {
    // Stepping back past the branch point returns to the main line.
    return { inExploration: false, ply };
  }
  return { ...cursor, ply };
}

/**
 * Plays a move from the current position. If it matches the next move on the
 * current branch we just step forward; otherwise it starts (or extends) the
 * exploration branch.
 */
export function playMove(
  line: Line,
  cursor: Cursor,
  move: { from: string; to: string; promotion?: string },
): { line: Line; cursor: Cursor } | null {
  const chess = new Chess(fenAt(line, cursor));
  let played: Move;
  try {
    played = chess.move(move);
  } catch {
    return null;
  }
  const pm = toPlayed(played);

  // Same as the next move on this branch: just step forward.
  const branch = cursor.inExploration && line.exploration
    ? [...line.main.slice(0, line.exploration.fromPly), ...line.exploration.moves]
    : line.main;
  if (branch[cursor.ply]?.san === pm.san) {
    return { line, cursor: { ...cursor, ply: cursor.ply + 1 } };
  }

  if (cursor.inExploration && line.exploration) {
    const { fromPly, moves } = line.exploration;
    const kept = moves.slice(0, cursor.ply - fromPly);
    return {
      line: { ...line, exploration: { fromPly, moves: [...kept, pm] } },
      cursor: { inExploration: true, ply: cursor.ply + 1 },
    };
  }
  return {
    line: { ...line, exploration: { fromPly: cursor.ply, moves: [pm] } },
    cursor: { inExploration: true, ply: cursor.ply + 1 },
  };
}

/** Drops the exploration and returns to the main line where it branched off. */
export function backToMainLine(line: Line): { line: Line; cursor: Cursor } {
  const ply = line.exploration?.fromPly ?? 0;
  return { line: { ...line, exploration: null }, cursor: { inExploration: false, ply } };
}

/** Legal destinations for each piece, in the format the board wants. */
export function legalDests(fen: string): Map<string, string[]> {
  const chess = new Chess(fen);
  const dests = new Map<string, string[]>();
  for (const m of chess.moves({ verbose: true })) {
    const list = dests.get(m.from) ?? [];
    list.push(m.to);
    dests.set(m.from, list);
  }
  return dests;
}

// Turns Stockfish's numbers into "how likely is each side to win", and from
// there into how good each move was.
import { Chess } from 'chess.js';

export interface PosEval {
  /** Centipawns from White's point of view. */
  cp?: number;
  /** Mate in N from White's point of view (negative: Black mates). */
  mate?: number;
  /** The best moves from here, in UCI notation. */
  pv: string[];
  /** Set when the game is over in this position. */
  over?: 'white' | 'black' | 'draw';
}

/** The result, when the game is over in this position; otherwise null. */
export function finished(fen: string): PosEval | null {
  const chess = new Chess(fen);
  if (chess.isCheckmate()) return { pv: [], over: chess.turn() === 'w' ? 'black' : 'white' };
  if (chess.isStalemate() || chess.isInsufficientMaterial()) return { pv: [], over: 'draw' };
  return null;
}

/** White's chances from 0 to 100: the curve Lichess uses, based on real games. */
export function whiteChances(e: PosEval): number {
  if (e.over) return e.over === 'white' ? 100 : e.over === 'black' ? 0 : 50;
  if (e.mate !== undefined) return e.mate > 0 ? 100 : 0;
  const cp = Math.max(-1000, Math.min(1000, e.cp ?? 0));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

export function evalLabel(e: PosEval): string {
  if (e.over) return e.over === 'white' ? '1-0' : e.over === 'black' ? '0-1' : '½-½';
  if (e.mate !== undefined) return `${e.mate < 0 ? '-' : ''}M${Math.abs(e.mate)}`;
  const pawns = (e.cp ?? 0) / 100;
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)}`;
}

/** Accuracy of one move from the chances it lost (Lichess's published formula). */
export function moveAccuracy(loss: number): number {
  return Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669 + 1));
}

/**
 * Accuracy over several moves. The plain average hides a few terrible moves
 * among many easy ones, so it is averaged with the harmonic mean.
 */
export function accuracyOf(losses: number[]): number | undefined {
  if (!losses.length) return undefined;
  const each = losses.map(moveAccuracy);
  const mean = each.reduce((a, b) => a + b, 0) / each.length;
  const harmonic = each.length / each.reduce((a, b) => a + 1 / Math.max(b, 5), 0);
  return Math.round((mean + harmonic) / 2);
}

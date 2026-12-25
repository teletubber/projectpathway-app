// The game against Stockfish: kept while it is being played, so changing tabs
// or closing the app doesn't lose it. Finished games go to the Analysis tab.
import { Chess } from 'chess.js';
import type { Game, Side, Site } from '../analysis/games';
import type { PlayedMove } from '../board/gameTree';
import { recordPracticeDay } from '../practice/progress';
import { fileStore } from '../settings/fileStore';

export interface Result {
  winner: Side | 'draw';
  /** "by checkmate"... */
  ending: string;
}

export interface PlayGame {
  id: string;
  /** The player's side. */
  side: Side;
  /** The opening it started from, when one was chosen. */
  opening?: string;
  /** Moves that were already on the board. */
  given: number;
  /** Stockfish's rating, and whose scale it is on. */
  elo: number;
  scale: Site;
  /** The player's own rating, when known. */
  rating?: number;
  startedAt: number;
  /** The whole game, in standard notation. */
  moves: string[];
  result?: Result;
}

/** All moves with their positions, and the result when the board decides it. Null when a move isn't legal. */
export function replay(sans: string[]): { moves: PlayedMove[]; result?: Result } | null {
  const chess = new Chess();
  const moves: PlayedMove[] = [];
  try {
    for (const san of sans) {
      const m = chess.move(san);
      moves.push({ san: m.san, from: m.from, to: m.to, fenAfter: m.after });
    }
  } catch {
    return null;
  }
  const draw = (ending: string): Result => ({ winner: 'draw', ending });
  const result = chess.isCheckmate() ? { winner: chess.turn() === 'w' ? 'black' : 'white', ending: 'by checkmate' } as Result
    : chess.isStalemate() ? draw('by stalemate')
      : chess.isInsufficientMaterial() ? draw('with too few pieces left')
        : chess.isThreefoldRepetition() ? draw('by repetition')
          : chess.isDrawByFiftyMoves() ? draw('by the 50-move rule')
            : undefined;
  return { moves, result };
}

export function readPlayGame(v: unknown): { game: PlayGame | null } | null {
  const g = (v as { game?: PlayGame } | null)?.game;
  const ok = g && typeof g.id === 'string' && (g.side === 'white' || g.side === 'black') && Number.isFinite(g.elo) && Number.isFinite(g.given)
    && Number.isFinite(g.startedAt) && (g.scale === 'lichess' || g.scale === 'chesscom') && Array.isArray(g.moves) && replay(g.moves);
  return { game: ok ? g : null };
}

const store = fileStore<{ game: PlayGame | null }>('play', { game: null }, readPlayGame);
export const usePlayGame = () => store.use().game;
export const getPlayGame = () => store.get().game;

export function startGame(setup: Omit<PlayGame, 'id' | 'startedAt' | 'given' | 'result'>): PlayGame {
  const startedAt = Date.now();
  const game: PlayGame = { ...setup, id: `computer:${startedAt}`, startedAt, given: setup.moves.length };
  store.set({ game });
  return game;
}

const sideAt = (ply: number): Side => (ply % 2 === 0 ? 'white' : 'black');
/** How many moves the player made themselves. */
export const ownMoves = (g: PlayGame) => g.moves.filter((_, i) => i >= g.given && sideAt(i) === g.side).length;
/** Too short to say anything about. */
export const worthReviewing = (g: PlayGame) => ownMoves(g) >= 2;

function finish(game: PlayGame) {
  store.set({ game });
  if (game.result && worthReviewing(game)) recordPracticeDay();
}

/** Plays a move, in standard notation, if the game is still at `ply` moves. */
export function addMove(id: string, ply: number, san: string) {
  const game = store.get().game;
  if (!game || game.id !== id || game.result || game.moves.length !== ply) return;
  const moves = [...game.moves, san];
  const after = replay(moves);
  if (after) finish({ ...game, moves, result: after.result });
}

export function resign(id: string) {
  const game = store.get().game;
  if (!game || game.id !== id || game.result) return;
  finish({ ...game, result: { winner: game.side === 'white' ? 'black' : 'white', ending: 'by resignation' } });
}

export function dropGame() {
  store.set({ game: null });
}

/** The game as the Analysis tab knows it. */
export function toGame(g: PlayGame): Game {
  const me = { name: 'You', rating: g.rating };
  const bot = { name: 'Stockfish', rating: g.elo };
  return {
    id: g.id,
    site: 'computer',
    white: g.side === 'white' ? me : bot,
    black: g.side === 'white' ? bot : me,
    me: g.side,
    winner: g.result?.winner ?? null,
    ending: g.result?.ending ?? '',
    date: g.startedAt,
    moves: g.moves,
    given: g.given || undefined,
  };
}

// Turns games from Lichess, Chess.com or pasted text into one common shape.
import { Chess } from 'chess.js';
import { START_FEN } from '../board/gameTree';

export type Site = 'lichess' | 'chesscom';
export const SITE_NAME: Record<Site, string> = { lichess: 'Lichess', chesscom: 'Chess.com' };

export type Side = 'white' | 'black';
export interface PlayerInfo {
  name: string;
  rating?: number;
}

export interface Game {
  /** Unique across sites, e.g. "lichess:abcd1234". */
  id: string;
  site: Site | 'pasted' | 'computer';
  url?: string;
  white: PlayerInfo;
  black: PlayerInfo;
  /** The side the player was on. */
  me: Side;
  winner: Side | 'draw' | null;
  /** How it ended, e.g. "by checkmate"; empty when unknown. */
  ending: string;
  /** When it was played (ms since 1970). */
  date?: number;
  /** "blitz", "rapid"... */
  speed?: string;
  /** "10+0", or "1 day" for daily games. */
  clock?: string;
  /** Seconds each side starts with, and seconds added per move. */
  time?: { initial: number; increment: number };
  /** All moves, in standard notation. */
  moves: string[];
  /** Seconds left on the mover's clock after each move. */
  clocks?: number[];
  /** The first moves were already on the board: a game against Stockfish that started from an opening. */
  given?: number;
}

const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function timeText(initial: number, increment: number): string {
  const minutes = initial / 60;
  const shown = Number.isInteger(minutes) ? String(minutes) : initial < 60 ? `${initial}s` : minutes.toFixed(1);
  return `${shown}+${increment}`;
}

const LICHESS_ENDINGS: Record<string, string> = {
  mate: 'by checkmate', resign: 'by resignation', outoftime: 'on time', timeout: 'because a player left',
  stalemate: 'by stalemate', draw: '', cheat: 'by a fair-play ruling', insufficientMaterialClaim: 'with too few pieces left',
};

export function fromLichess(raw: unknown, username: string): Game | null {
  const g = raw as Raw;
  const moves = text(g?.moves).split(' ').filter(Boolean);
  // Only normal chess from the normal starting position.
  if (!g?.id || g.variant !== 'standard' || g.initialFen || !moves.length) return null;
  const player = (p: Raw): PlayerInfo => ({
    name: text(p?.user?.name) || (p?.aiLevel ? `Stockfish level ${p.aiLevel}` : 'Anonymous'),
    rating: num(p?.rating),
  });
  const white = player(g.players?.white);
  const black = player(g.players?.black);
  const clocks = Array.isArray(g.clocks) ? (g.clocks as number[]).slice(0, moves.length).map((c) => c / 100) : undefined;
  const drawn = ['draw', 'stalemate', 'insufficientMaterialClaim'].includes(g.status);
  return {
    id: `lichess:${g.id}`,
    site: 'lichess',
    url: `https://lichess.org/${g.id}`,
    white,
    black,
    me: black.name.toLowerCase() === username.toLowerCase() ? 'black' : 'white',
    winner: g.winner === 'white' || g.winner === 'black' ? g.winner : drawn || g.status === 'outoftime' ? 'draw' : null,
    ending: LICHESS_ENDINGS[g.status] ?? '',
    date: num(g.createdAt),
    speed: text(g.speed) || undefined,
    ...(g.clock
      ? { clock: timeText(g.clock.initial, g.clock.increment), time: { initial: g.clock.initial, increment: g.clock.increment } }
      : g.daysPerTurn ? { clock: `${g.daysPerTurn} day${g.daysPerTurn === 1 ? '' : 's'}` } : {}),
    moves,
    clocks: clocks?.length === moves.length ? clocks : undefined,
  };
}

const CHESSCOM_ENDINGS: Record<string, string> = {
  checkmated: 'by checkmate', resigned: 'by resignation', timeout: 'on time', abandoned: 'because a player left',
  agreed: 'by agreement', repetition: 'by repetition', stalemate: 'by stalemate', insufficient: 'with too few pieces left',
  '50move': 'by the 50-move rule', timevsinsufficient: 'on time, with too few pieces left to win',
};

/** The moves of a PGN's main line, with clock times when every move has one. */
export function readPgn(pgn: string): { moves: string[]; clocks?: number[]; headers: Record<string, string> } | null {
  const chess = new Chess();
  try {
    chess.loadPgn(pgn);
  } catch {
    return null;
  }
  const headers = chess.getHeaders() as Record<string, string>;
  const moves = chess.history();
  if (headers.FEN && headers.FEN !== START_FEN) return null;
  const clocks = [...pgn.matchAll(/\[%clk\s+(\d+):(\d+):([\d.]+)\]/g)].map((m) => Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]));
  return { moves, clocks: clocks.length === moves.length && moves.length ? clocks : undefined, headers };
}

/** "600", "600+5" (seconds) or "1/86400" (days per move). */
function readTimeControl(tc: string): Pick<Game, 'clock' | 'time'> {
  const live = /^(\d+)(?:\+(\d+))?$/.exec(tc);
  if (live) {
    const time = { initial: Number(live[1]), increment: Number(live[2] ?? 0) };
    return { clock: timeText(time.initial, time.increment), time };
  }
  const daily = /^1\/(\d+)$/.exec(tc);
  if (!daily) return {};
  const days = Math.max(1, Math.round(Number(daily[1]) / 86400));
  return { clock: `${days} day${days === 1 ? '' : 's'}` };
}

export function fromChesscom(raw: unknown, username: string): Game | null {
  const g = raw as Raw;
  if (!g?.url || g.rules !== 'chess' || !g.pgn) return null;
  const pgn = readPgn(g.pgn);
  if (!pgn?.moves.length) return null;
  const player = (p: Raw): PlayerInfo => ({ name: text(p?.username) || 'Anonymous', rating: num(p?.rating) });
  const white = player(g.white);
  const black = player(g.black);
  const winner = g.white?.result === 'win' ? 'white' : g.black?.result === 'win' ? 'black' : 'draw';
  const how = winner === 'white' ? g.black?.result : g.white?.result;
  return {
    id: `chesscom:${g.uuid || g.url}`,
    site: 'chesscom',
    url: g.url,
    white,
    black,
    me: black.name.toLowerCase() === username.toLowerCase() ? 'black' : 'white',
    winner,
    ending: CHESSCOM_ENDINGS[how] ?? '',
    date: g.end_time ? g.end_time * 1000 : undefined,
    speed: text(g.time_class) || undefined,
    ...readTimeControl(text(g.time_control)),
    moves: pgn.moves,
    clocks: pgn.clocks,
  };
}

/** A game pasted as PGN text (or just its moves). Null when it can't be read. */
export function fromPgn(pgn: string, me: Side): Game | null {
  const read = readPgn(pgn.trim());
  if (!read?.moves.length) return null;
  const h = read.headers;
  const name = (v: string | undefined, fallback: string) => (v && v !== '?' ? v : fallback);
  const rating = (v: string | undefined) => (v && Number(v) ? Number(v) : undefined);
  let sum = 7;
  for (const ch of read.moves.join(' ')) sum = (sum * 31 + ch.charCodeAt(0)) | 0;
  const day = /^(\d{4})\.(\d\d)\.(\d\d)$/.exec(h.Date ?? '');
  return {
    id: `pasted:${me}:${(sum >>> 0).toString(36)}`,
    site: 'pasted',
    white: { name: name(h.White, 'White'), rating: rating(h.WhiteElo) },
    black: { name: name(h.Black, 'Black'), rating: rating(h.BlackElo) },
    me,
    winner: h.Result === '1-0' ? 'white' : h.Result === '0-1' ? 'black' : h.Result === '1/2-1/2' ? 'draw' : null,
    ending: read.moves[read.moves.length - 1].endsWith('#') ? 'by checkmate' : '',
    date: day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])).getTime() : undefined,
    ...readTimeControl(h.TimeControl ?? ''),
    moves: read.moves,
    clocks: read.clocks,
  };
}

export const outcome = (g: Game): 'won' | 'lost' | 'drew' | null =>
  g.winner === null ? null : g.winner === 'draw' ? 'drew' : g.winner === g.me ? 'won' : 'lost';

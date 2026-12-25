// Explains in plain words why a move was good or bad. Everything said here is
// read off the board or off Stockfish's line, never guessed.
import { Chess, type Color, type Move, type PieceSymbol, type Square } from 'chess.js';
import type { PosEval } from './evals';

export const PIECE: Record<PieceSymbol, string> = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
const POINTS: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const SIDE: Record<Color, string> = { w: 'White', b: 'Black' };
const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');

/** What kind of mistake it was; used to find patterns. */
export type Tag =
  | 'hung' // put a piece where it can be taken
  | 'left' // didn't deal with an attack that was already there
  | 'guard' // moved a piece that was guarding something
  | 'fork' // walked into a double attack
  | 'material' // loses material some other way
  | 'mate-allowed'
  | 'mate-missed'
  | 'win-missed' // could have won material
  | 'development'
  | 'quiet'; // no direct loss, just a weaker position

/** "14.Nf3" or "14...Nf6"; `ply` counts from 0. */
export const moveLabel = (ply: number, san: string) => `${Math.floor(ply / 2) + 1}${ply % 2 ? '...' : '.'}${san}`;

/** Plays engine moves out on the board; stops at the first that doesn't fit. */
export function playOut(fen: string, uci: string[], max = 10): Move[] {
  const chess = new Chess(fen);
  const out: Move[] = [];
  for (const u of uci.slice(0, max)) {
    try {
      out.push(chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }));
    } catch {
      break;
    }
  }
  return out;
}

/** "14.Nxe5 Nxe5 15.d4" */
export function lineText(moves: Move[], ply: number): string {
  return moves.map((m, i) => (i === 0 || (ply + i) % 2 === 0 ? moveLabel(ply + i, m.san) : m.san)).join(' ');
}

const a = (p: PieceSymbol) => `a ${PIECE[p]}`;
const COUNT = ['', 'a', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
function listPieces(pieces: PieceSymbol[]): string {
  const parts = (['q', 'r', 'b', 'n', 'p'] as PieceSymbol[]).flatMap((t) => {
    const n = pieces.filter((p) => p === t).length;
    return n ? [n === 1 ? a(t) : `${COUNT[n] ?? n} ${PIECE[t]}s`] : [];
  });
  return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

export interface Swing {
  /** Points `side` gained (negative: lost) once the captures are over. */
  net: number;
  /** How many moves of the line that takes. */
  length: number;
  /** "a knight", "a knight for a pawn": what the side that comes out ahead won. */
  what: string;
}

/**
 * What a line wins or loses for `side`, counted when the captures have
 * stopped. A gain only counts if it is still there at the end of the line, so
 * a piece that is won back a move later isn't reported as lost. `earlier` has the
 * captures just before the line, so finishing a trade isn't counted as a win.
 */
export function swingOf(moves: Move[], side: Color, atLeast = 1, earlier: Move[] = []): Swing {
  const taken: Record<Color, PieceSymbol[]> = { w: [], b: [] };
  for (const m of earlier) if (m.captured) taken[m.color].push(m.captured);
  let bonus = 0;
  const stops: { net: number; length: number; what: string }[] = [];
  moves.forEach((m, i) => {
    if (m.captured) taken[m.color].push(m.captured);
    if (m.promotion) bonus += (m.color === side ? 1 : -1) * (POINTS[m.promotion] - 1);
    const next = moves[i + 1];
    // Still in the middle of an exchange, or answering a check: keep going.
    if (i + 1 < atLeast || next?.captured || next?.promotion || (next && m.san.includes('+'))) return;
    // The line breaks off in the middle of an exchange: nobody knows how it ends.
    if (!next && m.captured && !m.san.includes('#') && attackers(m.after, m.to, other(m.color)).length) return;
    const mine = [...taken[side]];
    const theirs = [...taken[other(side)]];
    // Equal pieces cancel out: first the same kind, then bishop against knight.
    const cancel = (same: (x: PieceSymbol, y: PieceSymbol) => boolean) => {
      for (let j = mine.length - 1; j >= 0; j--) {
        const k = theirs.findIndex((t) => same(t, mine[j]));
        if (k >= 0) {
          theirs.splice(k, 1);
          mine.splice(j, 1);
        }
      }
    };
    cancel((x, y) => x === y);
    cancel((x, y) => POINTS[x] === POINTS[y]);
    const sum = (l: PieceSymbol[]) => l.reduce((n, p) => n + POINTS[p], 0);
    const net = sum(mine) - sum(theirs) + bonus;
    const [won, paid] = net >= 0 ? [mine, theirs] : [theirs, mine];
    let what = won.length ? `${listPieces(won)}${paid.length ? ` for ${listPieces(paid)}` : ''}` : '';
    if (bonus) what = what ? `${what}, with a new queen on the board` : 'a new queen';
    stops.push({ net, length: i + 1, what });
  });
  const end = stops[stops.length - 1];
  const zero = { net: 0, length: Math.min(moves.length, 4), what: '' };
  if (!end || Math.abs(end.net) < 1) return zero;
  return stops.find((s) => Math.sign(s.net) === Math.sign(end.net) && Math.abs(s.net) >= 1) ?? zero;
}

/** The captures just played, back to the last quiet move (checks and answers to them don't count as quiet). */
export function exchangeBefore(played: Move[]): Move[] {
  let from = played.length;
  while (from > 0 && played.length - from < 8) {
    const m = played[from - 1];
    if (!m.captured && !m.san.includes('+') && !played[from - 2]?.san.includes('+')) break;
    from--;
  }
  return played.slice(from);
}

/** The smaller of what a line wins by itself and with the trade before it, so neither is overstated. */
function fairSwing(moves: Move[], side: Color, atLeast: number, earlier: Move[]): Swing {
  const alone = swingOf(moves, side, atLeast);
  const whole = swingOf(moves, side, atLeast, earlier);
  if (Math.sign(alone.net) !== Math.sign(whole.net)) return { net: 0, length: alone.length, what: '' };
  return Math.abs(alone.net) <= Math.abs(whole.net) ? alone : whole;
}

/** Only captures, checks and answers to checks: easy to follow even when long. */
const forcing = (moves: Move[]) => moves.every((m, i) => m.captured || m.san.includes('+') || moves[i - 1]?.san.includes('+'));

/** A pawn at the end of a long line is not a reason a player can use. */
const clear = (s: Swing, longest: number, line: Move[]) => forcing(line.slice(0, s.length)) && Math.abs(s.net) >= 2 || s.length <= (Math.abs(s.net) >= 2 ? longest : Math.min(longest, 3));

const attackers = (fen: string, sq: Square, by: Color) => new Chess(fen).attackers(sq, by);

/** Whether a piece can simply be taken at a profit: undefended, or attacked by something cheaper. */
function inDanger(fen: string, sq: Square): boolean {
  const chess = new Chess(fen);
  const p = chess.get(sq);
  if (!p || p.type === 'k') return false;
  const by = chess.attackers(sq, other(p.color));
  if (!by.length) return false;
  if (!chess.attackers(sq, p.color).length) return true;
  return by.some((s) => POINTS[chess.get(s)!.type] < POINTS[p.type]);
}

function squaresOf(fen: string, color: Color): { square: Square; type: PieceSymbol }[] {
  return new Chess(fen).board().flat().filter((p) => p !== null && p.color === color).map((p) => ({ square: p!.square, type: p!.type }));
}

const HOME: Record<Color, Partial<Record<Square, PieceSymbol>>> = {
  w: { b1: 'n', g1: 'n', c1: 'b', f1: 'b' },
  b: { b8: 'n', g8: 'n', c8: 'b', f8: 'b' },
};
/** Knights and bishops that haven't left their starting squares. */
export function undeveloped(fen: string, color: Color): string[] {
  const chess = new Chess(fen);
  return Object.entries(HOME[color]).flatMap(([sq, type]) => {
    const p = chess.get(sq as Square);
    return p?.color === color && p.type === type ? [`${PIECE[type]} on ${sq}`] : [];
  });
}

/** Whose pieces are "your" pieces in the text. */
export interface Voice {
  me: Color;
}
const own = (v: Voice, c: Color) => (c === v.me ? 'your' : 'their');
const subject = (v: Voice, c: Color) => (c === v.me ? 'you' : SIDE[c]);
const verb = (v: Voice, c: Color, plain: string, s: string) => (c === v.me ? plain : s);

/**
 * What a move does, as a phrase that follows "It ..." ("develops your knight").
 * Undefined when nothing concrete can be said.
 */
export function pointOf(
  fen: string, uci: string[], e: PosEval, v: Voice, ply: number,
  /** The moves of the game before this one. */
  played: Move[],
  /** `longest`: how many moves ahead a gain may lie. `counted`: `e` is the evaluation before the move, so its mate count includes it. */
  { longest = 3, counted = false } = {},
): string | undefined {
  const line = playOut(fen, uci);
  const m = line[0];
  if (!m) return undefined;
  const c = m.color;
  const foe = other(c);
  const mine = own(v, c);
  const theirs = own(v, foe);
  const after = m.after;
  if (m.san.endsWith('#')) return 'is checkmate';
  const mate = e.mate !== undefined ? (c === 'w' ? e.mate : -e.mate) : 0;
  if (mate > 0) return counted && mate > 1 ? `forces checkmate in ${mate}` : 'leads to a forced checkmate';

  const previous = played[played.length - 1];
  if (previous?.captured && previous.to === m.to && m.captured) return `takes back on ${m.to}`;
  const exchange = exchangeBefore(played);
  const gain = fairSwing(line, c, 1, exchange);
  // The last capture of a trade doesn't win anything by itself.
  const single = gain.length === 1 && exchange.length > 0;
  if (gain.net >= 1 && clear(gain, longest, line) && !single) {
    const free = gain.length === 1 && m.captured;
    if (free) return `wins ${gain.what} on ${m.to}`;
    return `wins ${gain.what} after ${lineText(line.slice(0, gain.length), ply)}`;
  }
  if (m.isKingsideCastle() || m.isQueensideCastle()) return `gets ${mine} king to safety and brings a rook toward the center`;

  const points: string[] = [];
  if (m.piece !== 'k' && inDanger(fen, m.from) && !inDanger(after, m.to)) points.push(`moves ${mine} ${PIECE[m.piece]} out of danger`);
  if (m.captured) points.push(`takes the ${PIECE[m.captured]} on ${m.to}`);
  const saved = squaresOf(after, c).find(
    (p) => p.square !== m.to && inDanger(fen, p.square) && !inDanger(after, p.square),
  );
  if (saved) points.push(`protects ${mine} ${PIECE[saved.type]} on ${saved.square}`);
  if (m.san.includes('+')) points.push('gives check');
  const targets = squaresOf(after, foe)
    .filter((p) => p.type !== 'k' && !inDanger(fen, p.square) && inDanger(after, p.square) && attackers(after, p.square, c).includes(m.to))
    .sort((x, y) => POINTS[y.type] - POINTS[x.type])
    .slice(0, 2);
  // An attack on just a pawn is rarely the point of a move.
  if (targets[0] && targets[0].type !== 'p') points.push(`attacks ${theirs} ${targets.map((t) => `${PIECE[t.type]} on ${t.square}`).join(' and ')}`);
  if (points.length < 2 && ply < 30 && HOME[c][m.from] === m.piece) points.push(`develops ${mine} ${PIECE[m.piece]}`);
  if (!points.length && m.piece === 'p' && ply < 24 && ['d4', 'e4', 'd5', 'e5'].includes(m.to)) points.push('claims space in the center');
  if (!points.length && m.piece === 'r') {
    const file = m.to[0];
    if (file !== m.from[0] && !new Chess(after).board().flat().some((p) => p?.type === 'p' && p.square[0] === file)) {
      points.push(`puts ${mine} rook on the open ${file}-file, where nothing blocks it`);
    }
  }
  if (!points.length && m.piece === 'k' && new Chess(after).board().flat().filter((p) => p && p.type !== 'p' && p.type !== 'k').length <= 4) {
    points.push(`brings ${mine} king into play for the endgame`);
  }
  return points.length ? points.slice(0, 2).join(' and ') : undefined;
}

export interface MoveFacts {
  fen: string;
  ply: number;
  /** The move played. */
  uci: string;
  /** The position before and after it. */
  before: PosEval;
  after: PosEval;
  /** The moves of the game before this one. */
  played: Move[];
  /** This piece has moved before (to spot moving twice in the opening). */
  movedBefore?: boolean;
}

export interface Explanation {
  /** What goes wrong. */
  problem: string;
  /** What was better and why. */
  better: string;
  tag: Tag;
  /** The opponent's best reply, to draw on the board. */
  reply?: { from: string; to: string };
}

/** Explains a move that lost a good part of the mover's chances. */
export function explainMistake(f: MoveFacts, v: Voice): Explanation {
  const [move] = playOut(f.fen, [f.uci]);
  const c = move.color;
  const foe = other(c);
  const You = subject(v, c);
  const foeName = foe === v.me ? 'you' : SIDE[foe];
  const mine = own(v, c);
  const have = verb(v, c, "you've", `${SIDE[c]} has`);
  const actual = playOut(f.fen, [f.uci, ...f.after.pv]);
  const replies = actual.slice(1);
  const reply = replies[0];
  const best = playOut(f.fen, f.before.pv);
  const forSide = (n: number | undefined) => (n === undefined ? 0 : c === 'w' ? n : -n);

  // ----- What was better -----
  const bestPoint = pointOf(f.fen, f.before.pv, f.before, v, f.ply, f.played, { longest: 6, counted: true });
  const bestLine = best.length > 1 && !bestPoint?.includes(' after ') ? ` The line goes ${lineText(best.slice(0, 5), f.ply)}.` : '';
  const better = best[0]
    ? `Better was **${moveLabel(f.ply, best[0].san)}**${bestPoint ? `: it ${bestPoint}.` : `, which keeps ${mine} position in better shape.`}${bestLine}`
    : '';
  const done = (tag: Tag, problem: string): Explanation => ({ tag, problem, better, reply: reply && { from: reply.from, to: reply.to } });

  // ----- Checkmate -----
  const mateAfter = f.after.over && f.after.over !== 'draw' ? 0 : forSide(f.after.mate);
  const mateBefore = forSide(f.before.mate);
  if (mateAfter < 0 && mateBefore >= 0) {
    const n = -mateAfter;
    return done('mate-allowed', n === 1
      ? `This allows checkmate on the next move: **${moveLabel(f.ply + 1, reply?.san ?? '')}**.`
      : `This lets ${foeName} force checkmate in ${n}: ${lineText(replies.slice(0, 7), f.ply + 1)}.`);
  }
  if (mateBefore > 0 && mateAfter <= 0 && !f.after.over) {
    return done('mate-missed', `${You === 'you' ? 'You' : You} had a forced checkmate in ${mateBefore} here and this move lets it go.`);
  }
  if (f.after.over === 'draw') return done('quiet', 'This ends the game in a draw at once.');

  // ----- Material -----
  const exchange = exchangeBefore(f.played);
  const previous = f.played[f.played.length - 1];
  const lost = fairSwing(actual, c, 2, exchange);
  const couldWin = fairSwing(best, c, 1, exchange);
  const left = swingOf(actual, c, 2, exchange);
  if (left.net <= -1 && previous?.captured && best[0]?.captured && best[0].to === previous.to && move.to !== previous.to) {
    return done('win-missed', `This doesn't take back on ${previous.to}, so ${have} lost ${left.what}.`);
  }
  if (lost.net <= -1 && reply && clear({ ...lost, length: lost.length - 1 }, 6, replies)) {
    const seq = lineText(actual.slice(1, Math.max(2, lost.length)), f.ply + 1);
    const result = `After ${seq}, ${have} lost ${lost.what}.`;
    if (reply.captured) {
      const sq = reply.to;
      const name = PIECE[reply.captured];
      if (sq === move.to) {
        const guarded = attackers(move.after, sq, c).length > 0;
        return done('hung', `The ${name} can be taken on ${sq}${guarded ? ', and taking back is not enough' : ', where nothing protects it'}. ${result}`);
      }
      if (inDanger(f.fen, sq)) return done('left', `${mine === 'your' ? 'Your' : 'Their'} ${name} on ${sq} was already in danger, and this move doesn't deal with that. ${result}`);
      if (attackers(f.fen, sq, c).includes(move.from) && !attackers(move.after, sq, c).includes(move.to)) {
        return done('guard', `The ${PIECE[move.piece]} was guarding the ${name} on ${sq}. Once it moved away, the ${name} could be taken. ${result}`);
      }
      return done('material', `This leaves the ${name} on ${sq} open to capture. ${result}`);
    }
    // A double attack, if the piece that moved then really takes something.
    const targets = squaresOf(reply.after, c).filter(
      (p) => attackers(reply.after, p.square, foe).includes(reply.to)
        && (p.type === 'k' || POINTS[p.type] > POINTS[reply.piece] || !attackers(reply.after, p.square, c).length),
    );
    if (targets.length >= 2 && replies[2]?.from === reply.to && replies[2].captured) {
      const names = targets.sort((x, y) => POINTS[y.type] - POINTS[x.type]).slice(0, 2).map((t) => `${PIECE[t.type]} on ${t.square}`);
      return done('fork', `This allows **${moveLabel(f.ply + 1, reply.san)}**, a fork: one ${PIECE[reply.piece]} attacks ${mine} ${names.join(' and ')} at the same time, and only one can be saved. ${result}`);
    }
    return done('material', `This allows **${moveLabel(f.ply + 1, reply.san)}**, and material is lost by force. ${result}`);
  }
  if (couldWin.net >= 1 && couldWin.net - lost.net >= 1 && clear(couldWin, 6, best)) {
    const chance = lineText(best.slice(0, couldWin.length), f.ply);
    return done('win-missed', `This misses a chance to win ${couldWin.what} with ${chance}.`);
  }

  // ----- No direct loss -----
  const home = undeveloped(move.after, c);
  const inOpening = f.ply < 24;
  const replyPoint = reply && pointOf(move.after, f.after.pv, f.after, v, f.ply + 1, [...f.played, move], { longest: 5, counted: true });
  const answer = reply && moveLabel(f.ply + 1, reply.san);
  const follow = replies.length > 2 && !replyPoint?.includes(' after ') ? ` The game could go on ${lineText(replies.slice(0, 4), f.ply + 1)}.` : '';
  const idea = reply ? ` ${foe === v.me ? 'Your' : `${SIDE[foe]}'s`} best answer is ${answer}${replyPoint ? `, which ${replyPoint}` : ''}.${follow}` : '';
  const rights = f.fen.split(' ')[2];
  const couldCastle = c === 'w' ? /[KQ]/.test(rights) : /[kq]/.test(rights);
  if (inOpening && move.piece === 'k' && couldCastle && !move.san.startsWith('O-O')) {
    return done('development', `Moving the king gives up the right to castle, so it stays in the middle where it is easier to attack.${idea}`);
  }
  if (inOpening && move.piece === 'q' && home.length >= 3) {
    return done('development', `The queen comes out early, while ${home.length} knights and bishops are still at home. It can be chased around while the other side develops.${idea}`);
  }
  if (inOpening && f.movedBefore && !move.captured && home.length >= 2) {
    return done('development', `This moves the same ${PIECE[move.piece]} again while the ${home.slice(0, 2).join(' and the ')} are still at home. In the opening, each move is best spent on a new piece.${idea}`);
  }
  if (inOpening && move.piece === 'p' && 'ah'.includes(move.to[0]) && home.length >= 2) {
    return done('development', `A pawn move at the edge of the board doesn't help the center, and ${home.length} knights and bishops are still at home.${idea}`);
  }
  return done('quiet', `This makes ${mine} position worse.${idea}`);
}

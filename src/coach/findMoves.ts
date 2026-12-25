// Finds the moves a player's question is about ("why not Nxe5?", "can my
// knight take on e5?"), so Stockfish can check exactly those.
import { Chess, type Move, type Square } from 'chess.js';

export interface AskedMove {
  /** The position the move would be played in. */
  fen: string;
  san: string;
  uci: string;
  /** When it would be played, for the coach: "possible now", "after 4. d4 exd4", … */
  when: string;
}

export interface Asked {
  moves: AskedMove[];
  /** Moves in the question that can't be played anywhere near here, and why. */
  illegal: { move: string; why: string }[];
}

/** A position a question could be about, other than the ones already played. */
export interface NearbyPosition {
  fen: string;
  when: string;
}

export interface Where {
  /** Positions from the start of the line to now. */
  history: string[];
  /** The moves played between them. */
  played: string[];
  /** Where the previous question's line ended. Comes first for "and then Bxd4?". */
  followUps?: NearbyPosition[];
  /** Positions that may come up next: in Stockfish's lines. Likeliest first. */
  nearby?: NearbyPosition[];
}

const PIECES: Record<string, string> = {
  king: 'k', queen: 'q', rook: 'r', castle: 'r', bishop: 'b', knight: 'n', horse: 'n', pawn: 'p',
};

const MAX_MOVES = 5;

/** Chess notation in a text: "Nf3", "exd5", "O-O", "e4", also "nf3" and "0-0". */
const NOTATION = /(?<![\w-])(?:[O0o]-[O0o](?:-[O0o])?|[KQRBNkqrn][a-h]?[1-8]?x?[a-h][1-8]|B[a-h]?[1-8]?x?[a-h][1-8]|b[a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8](?:=?[QRBNqrbn])?|[a-h][1-8](?:=?[QRBNqrbn])?)(?![\w-])/g;

export function notationIn(text: string): string[] {
  return [...new Set(text.match(NOTATION) ?? [])];
}

const plain = (san: string) => san.replace(/[+#=]/g, '');

/** Reads one written move in a position, or null if it isn't legal there. */
function read(written: string, legal: Move[]): Move | null {
  const castle = /^[O0o]-/.test(written);
  const text = plain(castle ? written.replace(/[0o]/g, 'O') : written);
  const exact = legal.find((m) => plain(m.san) === text);
  if (exact) return exact;
  if (castle) return null;
  const promoted = legal.find((m) => m.promotion === 'q' && plain(m.san) === `${text}Q`);
  if (promoted) return promoted;
  // "Nxe5" for a move that isn't a capture, "Ne5" for one that is, "nf3",
  // or more detail than needed ("Ngf3").
  const m = /^([KQRBNkqrbn])([a-h]?)([1-8]?)x?([a-h][1-8])$/.exec(text);
  if (!m) return null;
  const [, piece, file, rank, to] = m;
  const fits = legal.filter(
    (l) => l.piece === piece.toLowerCase() && l.to === to && l.from.startsWith(file) && l.from.endsWith(rank),
  );
  return fits.length === 1 ? fits[0] : null;
}

/** Moves described in words, in one position. */
function inWords(question: string, legal: Move[]): Move[] {
  const q = question.toLowerCase();
  const out: Move[] = [];
  const names = Object.keys(PIECES).join('|');
  // "knight takes e5", "bishop to c4", "knight take the pawn on e5"
  const piece = new RegExp(`\\b(${names})s?\\b(?:(?!\\b(?:${names})\\b)[^.?!,]){0,18}?\\b(?:to|takes?|taking|captures?|capturing|x)\\s+(?:back\\s+)?(?:(?:the|a|that|my|his|her|their)\\s+)?(?:(?:${names})\\s+)?(?:on\\s+)?([a-h][1-8])\\b`, 'g');
  for (const m of q.matchAll(piece)) out.push(...legal.filter((l) => l.piece === PIECES[m[1]] && l.to === m[2]));
  // "take on f7", "capture the pawn on e5"
  if (!out.length) {
    for (const m of q.matchAll(/\b(?:takes?|taking|captures?|capturing)\b[^.?!,]{0,20}?\b([a-h][1-8])\b/g)) {
      out.push(...legal.filter((l) => l.captured && l.to === m[1]));
    }
  }
  if (/\bcastl(?:e|es|ing)\b/.test(q)) {
    const long = /queen ?side|\blong\b/.test(q);
    out.push(...legal.filter((l) => l.san.startsWith('O-O') && l.san.startsWith('O-O-O') === long));
  }
  return out;
}

/** The same position with the other side to move, or null if that is impossible. */
export function passedFen(fen: string): string | null {
  const parts = fen.split(' ');
  parts[1] = parts[1] === 'w' ? 'b' : 'w';
  parts[3] = '-';
  const flipped = parts.join(' ');
  try {
    return new Chess(fen).inCheck() || new Chess(flipped).isGameOver() ? null : flipped;
  } catch {
    return null;
  }
}

/** "4. Nxe5" or "4... Nxe5". */
export function numbered(fen: string, san: string): string {
  const [, turn, , , , full] = fen.split(' ');
  return `${full}${turn === 'w' ? '.' : '...'} ${san}`;
}

/** Adds a move to a description: "after 4. d4", then "after 4. d4 exd4". */
export function continued(when: string | null, fen: string, san: string): string {
  if (!when?.startsWith('after ')) return `after ${numbered(fen, san)}`;
  return `${when} ${fen.split(' ')[1] === 'w' ? numbered(fen, san) : san}`;
}

/** Plays a written line from a position (either side may start). Gives the last move, or what went wrong. */
export function readLine(fen: string, line: string[]): { first: string; move: AskedMove } | { problem: string } {
  let at = fen;
  let when = 'possible now';
  let first = '';
  let move: AskedMove | null = null;
  for (const written of line) {
    let m = read(written.trim(), new Chess(at).moves({ verbose: true }));
    if (!m && !move) {
      const other = passedFen(at);
      m = other ? read(written.trim(), new Chess(other).moves({ verbose: true })) : null;
      if (m && other) {
        at = other;
        when = `if ${sideName(other)} could play it right now`;
      }
    }
    if (!m) return { problem: `${written} is not legal${move ? ` ${when}` : ''}: ${whyIllegal(written, at)}` };
    first ||= m.san;
    move = { fen: at, san: m.san, uci: m.lan, when };
    when = continued(when, at, m.san);
    at = m.after;
  }
  return move ? { first, move } : { problem: 'An empty line.' };
}

const sideName = (fen: string) => (fen.split(' ')[1] === 'w' ? 'White' : 'Black');
const pieceName = (type: string) => Object.keys(PIECES).find((n) => PIECES[n] === type)!;

/** Why a written move can't be played now, for either side. */
function whyIllegal(written: string, fen: string): string {
  if (/^[O0o]-/.test(written)) {
    return 'castling is not allowed here: the king or that rook has moved, a piece is in the way, or the king is in, passes through or lands in check';
  }
  const m = /^([KQRBNkqrbn]?)([a-h]?)([1-8]?)x?([a-h][1-8])/.exec(written);
  if (!m) return 'it is not a move in this position';
  const chess = new Chess(fen);
  const type = m[1] ? m[1].toLowerCase() : 'p';
  const to = m[4] as Square;
  const name = pieceName(type);
  const target = chess.get(to);
  const reasons = (['w', 'b'] as const).map((color) => {
    const who = color === 'w' ? 'White' : 'Black';
    const own = chess.board().flat().filter((p) => p && p.color === color && p.type === type);
    if (!own.length) return `${who} has no ${name}`;
    if (target?.color === color) return `${who}'s own ${pieceName(target.type)} is on ${to}`;
    const reaches = chess.attackers(to, color).filter((s) => chess.get(s)?.type === type);
    if (type !== 'p' && reaches.length) return `${who}'s ${name} on ${reaches[0]} is pinned or the king is in check, so it can't go to ${to}`;
    return `no ${who} ${name} can reach ${to} (${who}'s: ${own.map((p) => p!.square).join(', ')})`;
  });
  return reasons.join('; ');
}

/**
 * Finds every move a question names and the position it belongs to:
 * the position on the board; after the moves named before it ("if I play d4
 * and they take exd4"); a move already played; the other side's next move
 * ("what if Black plays Bxd4?"); a position that may come up soon; or a
 * choice missed earlier in the line.
 */
export function askedMoves(question: string, { history, played, followUps = [], nearby = [] }: Where): Asked {
  const now = history[history.length - 1];
  const moves: AskedMove[] = [];
  const illegal: Asked['illegal'] = [];
  const cache = new Map<string, Move[]>();
  const legal = (fen: string) => {
    let l = cache.get(fen);
    if (!l) cache.set(fen, (l = new Chess(fen).moves({ verbose: true })));
    return l;
  };
  const passed = passedFen(now);
  /** The line built up by the question itself. */
  let chain: NearbyPosition | null = null;
  const goesOn = /^\W*(?:and|then|so|but|ok|after that)\b|\bthen\b/i.test(question);

  const add = (fen: string, m: Move, when: string) => {
    if (!moves.some((x) => x.fen === fen && x.uci === m.lan) && moves.length < MAX_MOVES) moves.push({ fen, san: m.san, uci: m.lan, when });
  };
  const follow = (at: NearbyPosition | null, fen: string, m: Move) => {
    chain = { fen: m.after, when: continued(at?.when ?? null, fen, m.san) };
  };

  /** Looks for a move with `find` in every place it could belong; true when found. */
  const place = (find: (fen: string) => Move[], square: boolean, reply = false): boolean => {
    const before = goesOn && !moves.length ? followUps.find((f) => find(f.fen).length) : reply ? chain : null;
    const [next] = before ? find(before.fen) : [];
    if (before && next) {
      add(before.fen, next, before.when);
      follow(before, before.fen, next);
      return true;
    }
    const here = find(now);
    if (here.length) {
      here.forEach((m) => add(now, m, 'possible now'));
      follow(null, now, here[0]);
      return true;
    }
    if (chain) {
      const at: NearbyPosition = chain;
      const next = find(at.fen);
      if (next.length) {
        next.forEach((m) => add(at.fen, m, at.when));
        follow(at, at.fen, next[0]);
        return true;
      }
    }
    for (let i = history.length - 2; i >= 0; i--) {
      const done = find(history[i]).find((m) => m.san === played[i]);
      if (done) {
        add(history[i], done, 'already played in this line');
        return true;
      }
    }
    let found = false;
    const soon = [...followUps, ...nearby].find((n) => find(n.fen).length);
    if (soon) {
      const [m] = find(soon.fen);
      add(soon.fen, m, soon.when);
      follow(soon, soon.fen, m);
      found = true;
    } else if (passed && find(passed).length) {
      find(passed).forEach((m) => add(passed, m, `if ${sideName(passed)} could play it right now`));
      found = true;
    }
    // The choice at a recent move; only the last few, or old positions crowd out the current one.
    for (let i = history.length - 2; i >= Math.max(0, history.length - (square ? 3 : 5)); i--) {
      const [m] = find(history[i]);
      if (!m) continue;
      add(history[i], m, `possible earlier, instead of ${numbered(history[i], played[i])}`);
      found = true;
      break;
    }
    return found;
  };

  let previous = '';
  for (const written of question.match(NOTATION) ?? []) {
    // "Nxd4 Nxd4": the same words twice are a move and the reply to it.
    const reply = written === previous;
    previous = written;
    // A bare square is a pawn move ("why not e4?") or just a square ("the pawn on e5").
    const square = /^[a-h][1-8]$/.test(written);
    if (square && !new RegExp(`(?:^|\\b(?:play|plays|played|playing|push|pushes|pushing|not|about|was|is|if|with|after|or|and|then|than|vs|instead of)\\s+|\\d\\.+\\s*|,\\s*)${written}\\b`, 'i').test(question)) continue;
    const hit = place((fen) => {
      const m = read(written, legal(fen));
      return m ? [m] : [];
    }, square, reply);
    if (!hit && !square) illegal.push({ move: written, why: whyIllegal(written, now) });
  }
  if (!moves.length && !illegal.length) place((fen) => inWords(question, legal(fen)), false);
  return { moves, illegal };
}

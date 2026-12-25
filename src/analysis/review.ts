// The game review: judges every move, explains the important ones and draws
// the lessons from them.
import type { Move } from 'chess.js';
import { lineFromSan, type Line } from '../board/gameTree';
import { accuracyOf, whiteChances, type PosEval } from './evals';
import { explainMistake, moveLabel, playOut, pointOf, undeveloped, type Explanation, type Tag, type Voice } from './explain';
import { outcome, type Game, type Side } from './games';

export type Judgment = 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';
export const MARKS: Partial<Record<Judgment, string>> = { inaccuracy: '?!', mistake: '?', blunder: '??' };
export const JUDGMENT_NAME: Record<Judgment, string> = {
  best: 'Best move', good: 'Good move', inaccuracy: 'Inaccuracy', mistake: 'Mistake', blunder: 'Blunder',
};

export interface ReviewedMove {
  /** Counted from 0. */
  ply: number;
  san: string;
  side: Side;
  mine: boolean;
  judgment: Judgment;
  /** Winning chances the mover lost (0–100). */
  loss: number;
  /** The mover's chances before and after. */
  before: number;
  after: number;
  /** For mistakes. */
  explanation?: Explanation;
  /** For good moves: what the move does, when something concrete can be said. */
  point?: string;
  /** Squares of Stockfish's best move. */
  best?: { from: string; to: string; san: string };
  /** Seconds spent on this move. */
  spent?: number;
  /** Seconds left after it. */
  left?: number;
}

export interface Phase {
  name: 'Opening' | 'Middlegame' | 'Endgame';
  accuracy?: number;
  /** Moves the player made in it. */
  moves: number;
}

export interface Lesson {
  title: string;
  text: string;
  /** Moves (ply) that show it. */
  examples: number[];
}

export interface Review {
  game: Game;
  line: Line;
  history: string[];
  evals: PosEval[];
  moves: ReviewedMove[];
  accuracy: Record<Side, number | undefined>;
  counts: Record<Side, Record<'inaccuracy' | 'mistake' | 'blunder', number>>;
  phases: Phase[];
  /** The story of the game in one or two sentences. */
  story: string;
  /** The moves worth looking at, in order. */
  moments: number[];
  strengths: Lesson[];
  lessons: Lesson[];
  /** Kinds of serious mistakes the player made. */
  tags: Tag[];
}

const sideAt = (ply: number): Side => (ply % 2 === 0 ? 'white' : 'black');

function judge(loss: number, isBest: boolean): Judgment {
  if (isBest) return 'best';
  // Lichess's limits: 5, 10 and 15 points of winning chances.
  if (loss >= 15) return 'blunder';
  if (loss >= 10) return 'mistake';
  if (loss >= 5) return 'inaccuracy';
  return loss < 1 ? 'best' : 'good';
}

/** Knights, bishops, rooks and queens still on the board. */
const pieceCount = (fen: string) => (fen.split(' ')[0].match(/[nbrq]/gi) ?? []).length;

/** Where the middlegame and the endgame start (ply). */
export function phaseStarts(history: string[]): { middle: number; end: number } {
  let middle = history.length;
  let end = history.length;
  history.forEach((fen, i) => {
    if (end === history.length && pieceCount(fen) <= 6) end = i;
    if (middle === history.length && (i >= 24 || pieceCount(fen) <= 10 || (undeveloped(fen, 'w').length + undeveloped(fen, 'b').length <= 1))) middle = i;
  });
  return { middle: Math.min(middle, end), end };
}

const seconds = (s: number) => (s < 60 ? `${Math.round(s)} seconds` : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`);

/** "14.Nf3, 20.Qe2 and 25.h4" */
function moveNames(moves: ReviewedMove[], max = 4): string {
  const names = moves.slice(0, max).map((m) => moveLabel(m.ply, m.san));
  if (moves.length > max) return `${names.join(', ')} and ${moves.length - max} more`;
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}
const times = (n: number) => ['', 'Once', 'Twice', 'Three times', 'Four times', 'Five times', 'Six times'][n] ?? `${n} times`;

export function standing(chances: number): string {
  if (chances >= 90) return 'winning';
  if (chances >= 70) return 'clearly better';
  if (chances >= 57) return 'a little better';
  if (chances > 43) return 'about equal';
  if (chances > 30) return 'a little worse';
  if (chances > 10) return 'clearly worse';
  return 'losing';
}

function judgeMoves(game: Game, line: Line, history: string[], evals: PosEval[]): ReviewedMove[] {
  const voice: Voice = { me: game.me === 'white' ? 'w' : 'b' };
  const played: Move[] = [];
  const out: ReviewedMove[] = [];
  /** Squares each side's knights, bishops, rooks and queens have moved to. */
  const visited: Record<Side, Set<string>> = { white: new Set(), black: new Set() };
  line.main.forEach((m, ply) => {
    const fen = history[ply];
    const side = sideAt(ply);
    const before = evals[ply];
    const after = evals[ply + 1];
    const mover = (e: PosEval) => (side === 'white' ? whiteChances(e) : 100 - whiteChances(e));
    const bestMove = playOut(fen, before.pv.slice(0, 1))[0];
    const promotes = /=([QRBN])/.exec(m.san)?.[1].toLowerCase() ?? '';
    const uci = m.from + m.to + promotes;
    const isBest = before.pv[0] === uci;
    // Moves nobody chose during the game aren't judged.
    const given = ply < (game.given ?? 0);
    const loss = isBest || given ? 0 : Math.max(0, mover(before) - mover(after));
    let judgment = given ? 'good' : judge(loss, isBest);
    // Letting a short forced mate go is worth a word even when still winning.
    const mateFor = (e: PosEval) => (e.mate === undefined ? 0 : side === 'white' ? e.mate : -e.mate);
    const missedMate = !given && !isBest && mateFor(before) > 0 && mateFor(before) <= 3 && mateFor(after) <= 0 && !after.over;
    if (missedMate && (judgment === 'best' || judgment === 'good')) judgment = 'inaccuracy';
    const bad = judgment === 'inaccuracy' || judgment === 'mistake' || judgment === 'blunder';
    const increment = game.time?.increment ?? 0;
    const left = game.clocks?.[ply];
    const earlier = ply >= 2 ? game.clocks?.[ply - 2] : game.time?.initial;
    out.push({
      ply,
      san: m.san,
      side,
      mine: side === game.me,
      judgment,
      loss,
      before: mover(before),
      after: mover(after),
      explanation: bad ? explainMistake({ fen, ply, uci, before, after, played, movedBefore: visited[side].has(m.from) }, voice) : undefined,
      point: bad ? undefined : given ? 'part of the opening you chose' : pointOf(fen, isBest ? before.pv : [uci, ...after.pv], after, voice, ply, played),
      best: bestMove && !given ? { from: bestMove.from, to: bestMove.to, san: bestMove.san } : undefined,
      left,
      spent: left !== undefined && earlier !== undefined && game.time ? Math.max(0, earlier - left + increment) : undefined,
    });
    const [move] = playOut(fen, [uci]);
    played.push(move);
    visited[side].delete(m.from);
    if (move.piece !== 'p' && move.piece !== 'k') visited[side].add(m.to);
  });
  return out;
}

const serious = (m: ReviewedMove) => m.judgment === 'mistake' || m.judgment === 'blunder';

/** The mistake after which the eventual winner stayed on top. */
function turningPoint(game: Game, moves: ReviewedMove[]): ReviewedMove | undefined {
  if (!game.winner || game.winner === 'draw') return undefined;
  const winner = game.winner;
  const chances = (m: ReviewedMove) => (m.side === winner ? m.after : 100 - m.after);
  let from = moves.length;
  while (from > 0 && chances(moves[from - 1]) >= 57) from--;
  return moves[from] && moves[from].side !== winner && serious(moves[from]) ? moves[from] : undefined;
}

function tellStory(game: Game, moves: ReviewedMove[]): string {
  const result = outcome(game);
  const how = game.ending ? ` ${game.ending}` : '';
  const color = game.me === 'white' ? 'White' : 'Black';
  const mine = (m: ReviewedMove) => (m.mine ? m.after : 100 - m.after);
  const opening = result === 'won' ? `You won${how} as ${color}.` : result === 'lost' ? `You lost${how} as ${color}.` : result === 'drew' ? `You drew${how} as ${color}.` : `You played ${color}.`;
  const parts = [opening];
  const turn = turningPoint(game, moves);
  const peak = moves.reduce<ReviewedMove | undefined>((best, m) => (!best || mine(m) > mine(best) ? m : best), undefined);
  const low = moves.reduce<ReviewedMove | undefined>((worst, m) => (!worst || mine(m) < mine(worst) ? m : worst), undefined);
  if (turn) {
    parts.push(`The game turned for good on ${moveLabel(turn.ply, turn.san)}: ${turn.mine ? 'you were' : 'your opponent was'} ${standing(turn.before)} before it and ${standing(turn.after)} after it.`);
  }
  if ((result === 'lost' || result === 'drew') && peak && mine(peak) >= 80) {
    parts.push(`You were ${standing(mine(peak))} after ${moveLabel(peak.ply, peak.san)}, so this was a game you could have won.`);
  } else if (result === 'won' && low && mine(low) <= 20) {
    parts.push(`You came back from a ${mine(low) <= 10 ? 'losing' : 'much worse'} position after ${moveLabel(low.ply, low.san)}.`);
  }
  if (game.ending === 'on time' && result === 'lost' && moves.length) {
    const end = mine(moves[moves.length - 1]);
    if (end > 43) parts.push(`On the board you were ${standing(end)} when your time ran out.`);
  }
  return parts.join(' ');
}

function findLessons(game: Game, moves: ReviewedMove[], history: string[]): { lessons: Lesson[]; strengths: Lesson[] } {
  const lessons: (Lesson & { weight: number })[] = [];
  const strengths: Lesson[] = [];
  const mine = moves.filter((m) => m.mine);
  const theirs = moves.filter((m) => !m.mine);
  const bad = mine.filter(serious);
  const plies = (list: ReviewedMove[]) => list.map((m) => m.ply);
  const cost = (list: ReviewedMove[]) => list.reduce((n, m) => n + m.loss, 0);
  const tagged = (...tags: Tag[]) => bad.filter((m) => tags.includes(m.explanation!.tag));
  const add = (list: ReviewedMove[], title: string, text: string, extra = 0) => {
    if (list.length) lessons.push({ title, text, examples: plies(list), weight: cost(list) + extra });
  };

  const loose = tagged('hung', 'left', 'guard', 'material');
  add(loose, 'Check what can be taken',
    `${times(loose.length)} you lost material to a direct reply: ${moveNames(loose)}. Before you let go of a piece, ask “what can my opponent take after this?” and look at every one of your pieces, not just the one you're moving.`);
  const forks = tagged('fork');
  add(forks, 'Watch for forks', `You allowed a double attack with ${moveNames(forks)}. Look for squares where one enemy piece, most often a knight or the queen, could attack two of yours at once.`);
  const mated = tagged('mate-allowed');
  add(mated, 'Look for checks against your king', `${moveNames(mated)} allowed a forced checkmate. When enemy pieces are near your king, go through every check your opponent has before you do anything else.`);

  const missed = mine.filter((m) => m.explanation && (m.explanation.tag === 'win-missed' || m.explanation.tag === 'mate-missed') && m.judgment !== 'inaccuracy');
  // Mistakes by the opponent that weren't used.
  const gifts = theirs.filter((m) => serious(m) && m.after < 50 && moves[m.ply + 1]);
  const refused = gifts.filter((m) => moves[m.ply + 1].loss >= 8);
  const chances = [...new Map([...missed, ...refused.map((m) => moves[m.ply + 1])].map((m) => [m.ply, m])).values()]
    .filter((m) => ![...loose, ...forks, ...mated].includes(m))
    .sort((x, y) => x.ply - y.ply);
  add(chances, 'Take your chances',
    `${times(chances.length)} you had a strong move and played something else: ${moveNames(chances)}. After every move by your opponent, check three things in order: checks, captures, and attacks on bigger pieces.`);

  // ----- Time -----
  if (game.time) {
    const start = game.time.initial;
    const rushed = bad.filter((m) => m.spent !== undefined && m.spent <= Math.max(3, start / 120) && (m.left ?? 0) > start * 0.25);
    if (rushed.length >= 2 || (rushed.length === 1 && bad.length <= 2)) {
      add(rushed, 'Slow down on the important moves',
        `You played ${moveNames(rushed)} in ${rushed.length === 1 ? seconds(rushed[0].spent!) : `${seconds(Math.max(...rushed.map((m) => m.spent!)))} or less`}, with plenty of time left. A few more seconds to check your opponent's reply would have been affordable.`, 5);
    }
    const trouble = bad.filter((m) => m.left !== undefined && m.left < Math.min(30, start * 0.1));
    if (trouble.length >= 2) {
      const slow = mine.filter((m) => m.spent !== undefined).sort((x, y) => y.spent! - x.spent!)[0];
      add(trouble, 'Save time for the end',
        `${moveNames(trouble)} came with under ${seconds(Math.min(30, start * 0.1))} on your clock.${slow ? ` Your longest think was ${seconds(slow.spent!)} on ${moveLabel(slow.ply, slow.san)}.` : ''} Playing the opening moves you know quickly leaves more time for later.`);
    }
  }

  // ----- Development, at move 10 -----
  const me = game.me === 'white' ? 'w' : 'b';
  if (history.length > 20) {
    const home = undeveloped(history[20], me);
    const castle = mine.find((m) => m.san.startsWith('O-O'));
    if (home.length >= 3) {
      lessons.push({
        title: 'Bring your pieces out sooner',
        text: `After 10 moves your ${home.slice(0, -1).join(', ')} and ${home[home.length - 1]} hadn't moved yet. Try to have both knights and both bishops out, and your king castled, by about move 10.`,
        examples: [19], weight: 12,
      });
    } else if (castle && castle.ply < 20 && home.length <= 1) {
      strengths.push({ title: 'Good development', text: `You castled on move ${Math.floor(castle.ply / 2) + 1} and had ${home.length ? 'nearly all' : 'all'} your knights and bishops out by move 10.`, examples: [castle.ply] });
    }
    if (!castle && moves.length > 40 && home.length < 3) {
      const queens = (history[30].split(' ')[0].match(/q/gi) ?? []).length;
      if (queens === 2) lessons.push({ title: 'Get your king safe', text: "You never castled, and the queens stayed on. Castling early tucks the king away and connects your rooks.", examples: [], weight: 10 });
    }
  }
  const early = mine.filter((m) => m.explanation?.tag === 'development' && m.loss >= 5);
  if (early.length && !lessons.some((l) => l.title.startsWith('Bring your pieces'))) {
    add(early, 'Follow the opening principles', `${moveNames(early)} went against the basics: put pawns in the center, bring out a new piece each move, and castle.`);
  }

  // ----- What went well -----
  const used = gifts.filter((m) => moves[m.ply + 1].loss < 5);
  if (used.length) {
    strengths.push({
      title: 'You punished mistakes',
      text: `You answered ${used.length} of your opponent's ${gifts.length} serious mistake${gifts.length === 1 ? '' : 's'} with a strong move: ${moveNames(used.map((m) => moves[m.ply + 1]))}.`,
      examples: used.map((m) => m.ply + 1),
    });
  }
  if (mine.length >= 15 && !mine.some((m) => m.judgment === 'blunder')) strengths.push({ title: 'No blunders', text: 'You got through the whole game without one.', examples: [] });
  let run: ReviewedMove[] = [];
  let longest: ReviewedMove[] = [];
  for (const m of mine) {
    // The first five moves are usually known theory.
    run = m.ply >= 10 && m.judgment === 'best' ? [...run, m] : [];
    if (run.length > longest.length) longest = run;
  }
  if (longest.length >= 5) {
    strengths.push({ title: 'A strong run', text: `From ${moveLabel(longest[0].ply, longest[0].san)} you found ${longest.length} best moves in a row.`, examples: [longest[0].ply] });
  }
  lessons.sort((x, y) => y.weight - x.weight);
  return { lessons: lessons.slice(0, 3).map(({ weight: _, ...l }) => l), strengths: strengths.slice(0, 3) };
}

/** Builds the whole review from the game and Stockfish's view of every position. */
export function buildReview(game: Game, evals: PosEval[]): Review {
  const line = lineFromSan(game.moves);
  const history = [line.startFen, ...line.main.map((m) => m.fenAfter)];
  const moves = judgeMoves(game, line, history, evals);
  const chosen = moves.filter((m) => m.ply >= (game.given ?? 0));
  const of = (side: Side) => chosen.filter((m) => m.side === side);
  const counts = (side: Side) => ({
    inaccuracy: of(side).filter((m) => m.judgment === 'inaccuracy').length,
    mistake: of(side).filter((m) => m.judgment === 'mistake').length,
    blunder: of(side).filter((m) => m.judgment === 'blunder').length,
  });
  const { middle, end } = phaseStarts(history);
  const phase = (name: Phase['name'], from: number, to: number): Phase => {
    const list = chosen.filter((m) => m.mine && m.ply >= from && m.ply < to);
    return { name, accuracy: accuracyOf(list.map((m) => m.loss)), moves: list.length };
  };
  // The biggest moments, yours first in importance, then shown in game order.
  const important = moves
    .filter((m) => serious(m) || (m.mine && m.explanation?.tag === 'mate-missed'))
    .sort((x, y) => (y.loss + (y.mine ? 10 : 0)) - (x.loss + (x.mine ? 10 : 0)))
    .slice(0, 8)
    .sort((x, y) => x.ply - y.ply);
  return {
    game, line, history, evals, moves,
    accuracy: { white: accuracyOf(of('white').map((m) => m.loss)), black: accuracyOf(of('black').map((m) => m.loss)) },
    counts: { white: counts('white'), black: counts('black') },
    phases: [phase('Opening', 0, middle), phase('Middlegame', middle, end), phase('Endgame', end, moves.length)],
    story: tellStory(game, moves),
    moments: important.map((m) => m.ply),
    ...findLessons(game, moves, history),
    tags: moves.filter((m) => m.mine && serious(m)).map((m) => m.explanation!.tag),
  };
}

// ---------- Patterns over several games ----------

const HABITS: { tags: Tag[]; name: string; advice: string }[] = [
  { tags: ['hung', 'left', 'guard', 'material'], name: 'losing material to a direct reply', advice: 'Before each move, check what your opponent could take.' },
  { tags: ['win-missed', 'mate-missed'], name: 'missing a winning chance', advice: 'After each move by your opponent, look at checks and captures first.' },
  { tags: ['fork'], name: 'walking into forks', advice: 'Look for squares where one enemy piece would attack two of yours.' },
  { tags: ['mate-allowed'], name: 'allowing checkmate', advice: "Go through your opponent's checks when their pieces are near your king." },
  { tags: ['development'], name: 'falling behind in the opening', advice: 'Bring out a new piece each move and castle early.' },
];

/** The player's most common kind of serious mistake over several reviewed games. */
export function commonMistake(games: { tags: Tag[] }[]): { name: string; advice: string; count: number; games: number } | null {
  if (games.length < 3) return null;
  const rows = HABITS.map((h) => ({
    name: h.name,
    advice: h.advice,
    count: games.reduce((n, g) => n + g.tags.filter((t) => h.tags.includes(t)).length, 0),
    games: games.filter((g) => g.tags.some((t) => h.tags.includes(t))).length,
  })).sort((x, y) => y.count - x.count);
  return rows[0].count >= 3 && rows[0].games >= 2 ? rows[0] : null;
}

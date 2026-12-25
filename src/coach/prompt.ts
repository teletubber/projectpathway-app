// What the coach is told: the position, the course notes and Stockfish's
// findings. The model only has to explain them, because language models often
// get chess wrong when they work it out by themselves.
import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import { START_FEN } from '../board/gameTree';
import { lineText, type EngineLine, type Search } from './analysis';
import { askedMoves, continued, notationIn, numbered, passedFen, readLine, type AskedMove, type NearbyPosition } from './findMoves';

export interface CoachContext {
  /** Positions from the start of the line to now. */
  history: string[];
  /** The moves played to get here. */
  moves: string[];
  /** The side the player is on, when there is one. */
  side?: 'white' | 'black';
  course?: { title: string; summary: string; keyIdeas: string[]; line: string };
  /** Course explanations of the moves so far, oldest first. */
  notes?: { move: string; text: string }[];
  /** The plans at the end of the line, once it's finished. */
  plans?: { us: string; them: string };
  /**
   * The course is waiting for the player to find a move. The answer is then
   * left out of what the coach is told, so it can't give it away.
   */
  quiz?: boolean;
}

export const SYSTEM = `You are a friendly chess coach inside a chess-study app for openings, midgames and endgames. Your student is rated about 800.

Each question comes with FACTS: the exact position, the moves so far, course notes, and analysis by Stockfish, a very strong chess engine. Follow these rules:
- Trust the FACTS over your own chess judgment. Never contradict them.
- Always answer the question that was asked. If it needs a move or a follow-up that is not in the FACTS, call check_moves first: Stockfish can analyze any legal move for either side. Never answer that Stockfish has no line for a move, and never send the student away to try it on the board.
- Only claim that a move wins, loses, threatens or traps something if the FACTS show it. What a move attacks, defends or leaves undefended is listed there: use it to explain why the move is good or bad.
- If a move is not legal, say why and answer about the move the student probably meant.
- If a move appears in more than one situation in the FACTS, answer about the one the question is about.
- Explain the idea first: what the move tries to do and which principle it follows (center, development, king safety, undefended pieces). Then show the concrete line that proves it, in 2 to 5 moves, saying what happens at the end.
- When you walk through a line, describe each move exactly as the step-by-step list does (which piece moves, what it takes, what was lost). Do not add reasons or threats that the FACTS don't show.
- When a move is bad, say exactly how the opponent punishes it. When two moves are about equally good, say so.
- Use plain words. Explain any chess term the first time you use it. Turn evaluations into words ("White is about a pawn better") instead of only numbers. Differences under 0.3 pawns hardly matter at this level.
- Be concise: usually 80 to 180 words, in short paragraphs. Use **bold** for key moves and "- " lists when useful. No headings or tables.
- You are only here for chess. If asked about something else, say so kindly in one sentence.`;

const QUIZ = `IMPORTANT: the course is waiting for the student to find the next move by themselves. Do not name any move the student could play now, not even as an example or as part of a general plan, unless they named it first. Guide them with ideas and questions: what is attacked, which piece is not developed yet, what the opponent wants. If they ask about a specific move, explain fully why it is good or bad, but don't say what they should play instead. If they want the answer, tell them to use the hint or "show me the move" on the Lesson tab, or to try a move on the board.`;

const NAMES: Record<PieceSymbol, string> = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
const SIDES: Record<Color, string> = { w: 'White', b: 'Black' };

/** "+0.8 (White is better)", always from White's point of view. */
export function evalText(l: EngineLine): string {
  if (l.mate !== undefined) return `forced checkmate for ${l.mate > 0 ? 'White' : 'Black'} in ${Math.abs(l.mate)}`;
  const pawns = (l.cp ?? 0) / 100;
  const size = Math.abs(pawns);
  const who = pawns > 0 ? 'White' : 'Black';
  const words = size < 0.3 ? 'about equal' : size < 0.8 ? `${who} is slightly better` : size < 2 ? `${who} is clearly better` : `${who} is winning`;
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)} (${words})`;
}

/** An evaluation as one number, from the point of view of the side moving. */
function worth(l: EngineLine, turn: Color): number {
  const white = l.mate !== undefined ? Math.sign(l.mate) * (10000 - Math.abs(l.mate)) : (l.cp ?? 0);
  return turn === 'w' ? white : -white;
}

function comparedWithBest(l: EngineLine, best: EngineLine, turn: Color): string {
  const loss = worth(best, turn) - worth(l, turn);
  if (loss < 30) return 'as good as the best move, or nearly';
  if (l.mate !== undefined || best.mate !== undefined) return 'much worse than the best move';
  const pawns = (loss / 100).toFixed(1);
  return `${pawns} pawns worse than the best move${loss >= 200 ? ' (a blunder)' : loss >= 100 ? ' (a mistake)' : ''}`;
}

/** Where the pieces are, and which ones are under attack. */
export function boardFacts(fen: string): string {
  const chess = new Chess(fen);
  const pieces = chess.board().flat().filter((p) => p !== null);
  const list = (color: Color) =>
    pieces
      .filter((p) => p.color === color)
      .sort((a, b) => 'kqrbnp'.indexOf(a.type) - 'kqrbnp'.indexOf(b.type))
      .map((p) => `${NAMES[p.type]} ${p.square}`)
      .join(', ');
  const by = (squares: Square[]) => squares.map((s) => `${NAMES[chess.get(s)!.type]} ${s}`).join(' and ');
  const attacked = pieces
    .filter((p) => p.type !== 'k')
    .flatMap((p) => {
      const attackers = chess.attackers(p.square, p.color === 'w' ? 'b' : 'w');
      if (!attackers.length) return [];
      const defenders = chess.attackers(p.square, p.color);
      return [`${SIDES[p.color]} ${NAMES[p.type]} ${p.square}: attacked by ${by(attackers)}; ${defenders.length ? `defended by ${by(defenders)}` : 'NOT defended'}`];
    });
  return [
    `White pieces: ${list('w')}`,
    `Black pieces: ${list('b')}`,
    `Pieces under attack:${attacked.length ? `\n${attacked.map((a) => `- ${a}`).join('\n')}` : ' none'}`,
    `${SIDES[chess.turn()]} to move${chess.inCheck() ? ', and in check' : ''}.`,
  ].join('\n');
}

/**
 * How many moves of an engine line to show: up to the first quiet moment (no
 * captures in the next three moves), so the count of what was won and lost
 * isn't taken halfway through a trade.
 */
function quietLength(fen: string, uci: string[]): number {
  const chess = new Chess(fen);
  const captures: boolean[] = [];
  for (const u of uci) {
    try {
      captures.push(!!chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).captured);
    } catch {
      break;
    }
  }
  for (let i = 2; i <= Math.min(12, captures.length - 3); i++) if (!captures.slice(i, i + 3).includes(true)) return i;
  return Math.min(6, captures.length);
}

/** The first moves of an engine line spelled out one by one, with what was won and lost. */
export function stepByStep(fen: string, uci: string[], max = 5): string {
  const chess = new Chess(fen);
  const lost: Record<Color, PieceSymbol[]> = { w: [], b: [] };
  const steps: string[] = [];
  for (const u of uci.slice(0, max)) {
    let m;
    try {
      m = chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
    } catch {
      break;
    }
    const what = m.san.startsWith('O-O') ? 'castles' : `${NAMES[m.piece]} ${m.from} ${m.captured ? `takes the ${NAMES[m.captured]} on` : 'goes to'} ${m.to}`;
    if (m.captured) lost[m.color === 'w' ? 'b' : 'w'].push(m.captured);
    steps.push(`- ${SIDES[m.color]} ${m.san}: ${what}${m.promotion ? `, becoming a ${NAMES[m.promotion]}` : ''}${chess.isCheckmate() ? ', checkmate' : chess.inCheck() ? ', check' : ''}`);
  }
  // Equal trades cancel out, which leaves "a bishop for two pawns".
  for (const p of [...lost.w]) {
    const i = lost.b.indexOf(p);
    if (i < 0) continue;
    lost.b.splice(i, 1);
    lost.w.splice(lost.w.indexOf(p), 1);
  }
  const names = (list: PieceSymbol[]) =>
    (['q', 'r', 'b', 'n', 'p'] as const)
      .map((t) => ({ t, n: list.filter((p) => p === t).length }))
      .filter(({ n }) => n)
      .map(({ t, n }) => (n === 1 ? `a ${NAMES[t]}` : `${n} ${NAMES[t]}s`))
      .join(' and ') || 'nothing';
  const result = lost.w.length || lost.b.length
    ? `leaving out equal trades, White has lost ${names(lost.w)} and Black has lost ${names(lost.b)}`
    : 'nothing was won or lost';
  return `${steps.join('\n')}\n- After these moves: ${result}.`;
}

export function movesText(moves: string[], history: string[]): string {
  if (!moves.length) return history[0] === START_FEN ? 'none yet (starting position)' : 'none yet (a set position, not the start of a game)';
  return moves.map((san, i) => (i && history[i].split(' ')[1] === 'b' ? san : numbered(history[i], san))).join(' ');
}

/** What a move does on the board: what it attacks, protects and leaves behind. */
export function moveEffects(fen: string, uci: string): string {
  const before = new Chess(fen);
  const after = new Chess(fen);
  const m = after.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  const foe: Color = m.color === 'w' ? 'b' : 'w';
  const pieces = after.board().flat().filter((p) => p !== null);
  const name = (p: { type: PieceSymbol; square: Square }) => `${NAMES[p.type]} ${p.square}`;
  const out: string[] = [];
  const say = (label: string, list: string[]) => {
    if (list.length) out.push(`- ${label}: ${list.join(', ')}`);
  };
  const others = pieces.filter((p) => p.square !== m.to);
  say(`The ${NAMES[m.promotion ?? m.piece]} on ${m.to} now attacks`, others.filter((p) => p.color === foe && after.attackers(p.square, m.color).includes(m.to)).map(name));
  say(`Other ${SIDES[foe]} pieces newly attacked`, others
    .filter((p) => p.color === foe && !after.attackers(p.square, m.color).includes(m.to) && after.attackers(p.square, m.color).length > before.attackers(p.square, m.color).length)
    .map(name));
  say('It protects', others.filter((p) => p.color === m.color && p.type !== 'k' && after.attackers(p.square, m.color).includes(m.to)).map(name));
  const center = (['d4', 'e4', 'd5', 'e5'] as Square[]).filter((s) => after.attackers(s, m.color).includes(m.to) || s === m.to);
  say('Center squares it occupies or controls', center);
  const loose = pieces.filter((p) => p.type !== 'k' && p.color === m.color && after.attackers(p.square, foe).length && !after.attackers(p.square, m.color).length);
  say(`${SIDES[m.color]} pieces ${SIDES[foe]} can now take for free`, loose.map((p) => `${name(p)} (attacked by ${after.attackers(p.square, foe).map((s) => `${NAMES[after.get(s)!.type]} ${s}`).join(' and ')})`));
  return out.join('\n');
}

/** What the coach is told, and a way to look up more. */
export interface Facts {
  text: string;
  /** Positions the question led to, so a follow-up question can continue from there. */
  followUps: NearbyPosition[];
  /** Analyzes lines the coach asks for: moves from the position on the board, for either side. */
  check: (lines: string[][]) => Promise<string>;
}

/** Runs Stockfish on the question and writes the FACTS for the coach. */
export async function buildFacts(question: string, ctx: CoachContext, search: Search, followUps: NearbyPosition[] = []): Promise<Facts> {
  const fen = ctx.history[ctx.history.length - 1];
  const chess = new Chess(fen);
  const turn = chess.turn();
  const out: string[] = [];
  const section = (title: string, text: string) => out.push(`${title}:\n${text}`);

  if (ctx.course) {
    section('Course', [
      `${ctx.course.title}, taught for ${ctx.side === 'black' ? 'Black' : 'White'}. Line: ${ctx.course.line}`,
      // The overview often names the very moves the student has to find.
      ...(ctx.quiz ? [] : [ctx.course.summary, ...ctx.course.keyIdeas.map((k) => `- ${k}`)]),
    ].filter(Boolean).join('\n'));
  }
  if (ctx.side) out.push(`The student plays ${ctx.side === 'white' ? 'White' : 'Black'}.`);
  section('Moves so far', movesText(ctx.moves, ctx.history));
  if (ctx.notes?.length) section('Course notes on the latest moves', ctx.notes.map((n) => `- ${n.move}: ${n.text}`).join('\n'));
  if (ctx.plans) section('Course plans from here', `- For the student: ${ctx.plans.us}\n- For the opponent: ${ctx.plans.them}`);
  section(`Position now (FEN ${fen})`, boardFacts(fen));

  const nearby: NearbyPosition[] = [];
  const bestIn = new Map<string, EngineLine | undefined>();
  if (chess.isGameOver()) {
    out.push(chess.isCheckmate() ? `The game is over: ${SIDES[turn]} is checkmated.` : 'The game is over: it is a draw.');
  } else {
    const best = await search(fen, { lines: 3, time: 1500 });
    bestIn.set(fen, best[0]);
    if (best.length) {
      if (ctx.quiz) {
        section('Stockfish on this position', `With the best move, the evaluation is ${evalText(best[0])}. The best move is kept secret because the student has to find it.`);
      } else {
        section(`Stockfish's best moves for ${SIDES[turn]} now`, best.map((l, i) => `${i + 1}. ${lineText(fen, l.pv)}: ${evalText(l)}`).join('\n'));
        // Positions along these lines, nearest first: a question may be about a reply in one of them.
        const lines = best.map((l) => positionsAlong(fen, l.pv, 5));
        for (let depth = 0; depth < 5; depth++) for (const l of lines) if (l[depth]) nearby.push(l[depth]);
      }
    }
    const passed = passedFen(fen);
    if (passed) {
      const [threat] = await search(passed, { time: 500 });
      if (threat && best[0]) {
        const other: Color = turn === 'w' ? 'b' : 'w';
        const gain = worth(threat, other) - worth(best[0], other);
        section(
          `If ${SIDES[turn]} did nothing, ${SIDES[other]}'s best would be`,
          `${lineText(passed, threat.pv, 5)}: ${evalText(threat)}. ${gain >= 150 ? 'This is a real threat.' : 'This is a useful move, not a serious threat.'}`,
        );
      }
    }
  }

  const describe = async (m: AskedMove): Promise<string> => {
    const mover = new Chess(m.fen).turn();
    if (!bestIn.has(m.fen)) bestIn.set(m.fen, (await search(m.fen, { time: 800 }))[0]);
    const best = bestIn.get(m.fen);
    const [line] = await search(m.fen, { only: [m.uci], time: 800 });
    const title = `${SIDES[mover]}'s move ${numbered(m.fen, m.san)} (${m.when})`;
    if (!line || !best) return `${title}:\n${stepByStep(m.fen, [m.uci])}`;
    const effects = moveEffects(m.fen, m.uci);
    const length = quietLength(m.fen, line.pv);
    return [
      `${title}:`,
      effects && `What it does:\n${effects}`,
      `Expected line: ${lineText(m.fen, line.pv, length)}`,
      stepByStep(m.fen, line.pv, length),
      `Evaluation: ${evalText(line)}; ${comparedWithBest(line, best, mover)}.`,
      best.pv[0] === m.uci || (m.fen === fen && ctx.quiz) ? '' : `Best move there: ${lineText(m.fen, best.pv, 6)}: ${evalText(best)}.`,
    ].filter(Boolean).join('\n');
  };

  // The moves the question names, and the move just played.
  const asked = askedMoves(question, { history: ctx.history, played: ctx.moves, followUps, nearby });
  const last = ctx.moves.length ? askedMoves(ctx.moves[ctx.moves.length - 1], { history: ctx.history.slice(0, -1), played: ctx.moves.slice(0, -1) }).moves.slice(0, 1) : [];
  last.forEach((l) => (l.when = 'just played in this line'));
  const isLast = (m: AskedMove) => last.some((l) => m.fen === l.fen && m.uci === l.uci);
  for (const m of [...asked.moves.filter((m) => !isLast(m)), ...last]) out.push(await describe(m));
  if (asked.illegal.length) section('Not legal', asked.illegal.map((i) => `- ${i.move}: ${i.why}`).join('\n'));
  if (ctx.quiz) out.push(QUIZ);

  const check = async (lines: string[][]): Promise<string> => {
    const results: string[] = [];
    const named = notationIn(question).map(norm);
    for (const line of lines.slice(0, 3)) {
      const found = readLine(fen, line.slice(0, 8));
      if ('problem' in found) results.push(found.problem);
      // Looking up moves the student didn't name would give the answer away.
      else if (ctx.quiz && !named.includes(norm(found.first))) {
        results.push(`${line.join(' ')}: not available, because the student has to find the move and has not named this one.`);
      } else results.push(await describe(found.move));
    }
    return results.join('\n\n');
  };

  return {
    text: `FACTS\n\n${out.join('\n\n')}`,
    followUps: asked.moves.filter((m) => m.when !== 'already played in this line').flatMap((m) => {
      const after = new Chess(m.fen).moves({ verbose: true }).find((x) => x.lan === m.uci)!.after;
      return [{ fen: after, when: continued(m.when, m.fen, m.san) }];
    }).reverse(),
    check,
  };
}

/** The positions an engine line goes through, from after its first move. */
function positionsAlong(fen: string, uci: string[], max: number): NearbyPosition[] {
  const chess = new Chess(fen);
  const out: NearbyPosition[] = [];
  for (const [i, u] of uci.slice(0, max).entries()) {
    try {
      chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
    } catch {
      break;
    }
    out.push({ fen: chess.fen(), when: `after ${lineText(fen, uci, i + 1)}` });
  }
  return out;
}

/** Notation without the parts people leave out. */
const norm = (s: string) => s.replace(/[x=+#]/g, '').replace(/^0-0-0$/, 'O-O-O').replace(/^0-0$/, 'O-O');

/** Moves the coach named that were not in anything it was told (so nobody checked them). */
export function uncheckedMoves(reply: string, told: string): string[] {
  const known = new Set(notationIn(told).map(norm));
  return notationIn(reply).filter((m) => !/^[a-h][1-8]$/.test(m) && !known.has(norm(m)));
}

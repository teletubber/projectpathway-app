// Checks a course file: required fields, legal moves, and that every move
// has an explanation the first time its position appears.
// Used by the app (to refuse broken files) and by scripts/check-courses.ts.
import { Chess, validateFen } from 'chess.js';
import type { Course, CourseLine } from './types';

const VERDICTS = ['good-for-us', 'equal', 'playable', 'bad-for-us'];
const COLORS = ['green', 'red', 'blue', 'yellow'];
const SQUARE = /^[a-h][1-8]$/;

export interface ResolvedMove {
  san: string;
  from: string;
  to: string;
  fenBefore: string;
  fenAfter: string;
  /** Text for this move (its own, or inherited from an earlier line). */
  text: string;
  /** Hint shown before our move (its own, or inherited). Empty for their moves. */
  hint: string;
  ours: boolean;
  mistake: boolean;
  arrows: { from: string; to?: string; color?: 'green' | 'red' | 'blue' | 'yellow' }[];
  highlights: Record<string, 'green' | 'red' | 'blue' | 'yellow'>;
}

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** The position a line starts from. */
export const lineStart = (line: CourseLine): string => line.start ?? START_FEN;

/**
 * "3. Nf3" or "3... Nf6" for move `i` of a line. Lines that start from a set
 * position count from that position, and Black may be the first to move.
 */
export function moveLabel(i: number, san: string, start = START_FEN): string {
  const [, turn, , , , full] = start.split(' ');
  const ply = i + (turn === 'b' ? 1 : 0);
  return `${Number(full ?? 1) + Math.floor(ply / 2)}${ply % 2 ? '...' : '.'} ${san}`;
}

/** One move of a line, played out on the board. */
export interface PlayedMove {
  san: string;
  from: string;
  to: string;
  fenBefore: string;
  fenAfter: string;
}

// Playing a move with chess.js is the slow part of loading courses, and most
// lines share their first moves with other lines. So each (position, move)
// is played once for the whole app, and each line is played out once.
const stepCache = new Map<string, Omit<PlayedMove, 'fenBefore'> | null>();
const lineCache = new WeakMap<CourseLine, PlayedMove[]>();
let board: Chess | null = null;
let boardFen = '';

/**
 * Plays out a line. If a move is illegal the result stops before it, so a
 * result shorter than the line means the move at that index is illegal.
 */
export function playLine(line: CourseLine): PlayedMove[] {
  const cached = lineCache.get(line);
  if (cached) return cached;
  const out: PlayedMove[] = [];
  let fen = lineStart(line);
  for (const m of line.moves ?? []) {
    const san = m?.san;
    if (typeof san !== 'string') break;
    const key = `${fen} ${san}`;
    let step = stepCache.get(key);
    if (step === undefined) {
      if (!board) board = new Chess();
      if (boardFen !== fen) board.load(fen);
      try {
        const mv = board.move(san);
        boardFen = board.fen();
        step = { san: mv.san, from: mv.from, to: mv.to, fenAfter: boardFen };
      } catch {
        boardFen = '';
        step = null;
      }
      stepCache.set(key, step);
    }
    if (!step) break;
    out.push({ ...step, fenBefore: fen });
    fen = step.fenAfter;
  }
  lineCache.set(line, out);
  return out;
}

const isStr = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;

/** Returns a list of problems (empty = valid). */
export function validateCourse(course: Course, fileId?: string): string[] {
  const errors: string[] = [];
  const err = (msg: string) => errors.push(msg);
  if (typeof course !== 'object' || course === null) return ['File is not a JSON object'];

  if (!isStr(course.id)) err('Missing "id"');
  else if (fileId && course.id !== fileId) err(`"id" is "${course.id}" but the file is named "${fileId}.json"`);
  if (!isStr(course.title)) err('Missing "title"');
  if (course.section !== undefined) {
    if (course.section !== 'midgame' && course.section !== 'endgame') err('"section" must be "midgame" or "endgame"');
    if (!isStr(course.topic)) err('Missing "topic" (the heading in the library)');
    if (typeof course.order !== 'number') err('Missing "order" (its place in the section)');
    if (course.opening) err('Midgame and endgame courses have no "opening"');
  } else if (!isStr(course.opening)) err('Missing "opening" (the Lichess name of the opening)');
  if (course.side !== 'white' && course.side !== 'black') err('"side" must be "white" or "black"');
  if (course.status !== 'draft' && course.status !== 'ready') err('"status" must be "draft" or "ready"');

  const ov = course.overview;
  if (!ov || !isStr(ov.summary) || !isStr(ov.suits)) err('"overview" needs "summary" and "suits"');
  else if (!Array.isArray(ov.keyIdeas) || ov.keyIdeas.length < 3 || ov.keyIdeas.length > 5 || !ov.keyIdeas.every(isStr))
    err('"overview.keyIdeas" must list 3 to 5 ideas');

  if (!Array.isArray(course.lines) || course.lines.length === 0) {
    err('"lines" must have at least one line');
    return errors;
  }
  if (course.lines[0].kind !== 'main') err('The first line must be the main line ("kind": "main")');

  const ids = new Set<string>();
  const textByPosition = new Map<string, string>();
  const hintByPosition = new Map<string, string>();
  const ourTurn = course.side === 'white' ? 'w' : 'b';
  for (const line of course.lines) {
    const where = `Line "${line?.id ?? '?'}"`;
    if (!isStr(line.id)) err('A line is missing "id"');
    else if (ids.has(line.id)) err(`${where}: duplicate id`);
    ids.add(line.id);
    if (!isStr(line.title)) err(`${where}: missing "title"`);
    if (!['main', 'variation', 'trap'].includes(line.kind)) err(`${where}: "kind" must be main, variation or trap`);
    if (line.kind === 'trap' && line.trapFor !== 'us' && line.trapFor !== 'them') err(`${where}: traps need "trapFor": "us" or "them"`);
    if (!VERDICTS.includes(line.verdict)) err(`${where}: "verdict" must be one of ${VERDICTS.join(', ')}`);
    if (line.group !== undefined && !isStr(line.group)) err(`${where}: "group" must be text`);
    if (!line.plans || !isStr(line.plans.us) || !isStr(line.plans.them)) err(`${where}: "plans" needs "us" and "them"`);
    if (course.section && line.start === undefined) err(`${where}: midgame and endgame lines need a "start" position`);
    if (line.start !== undefined) {
      const fen = typeof line.start === 'string' ? validateFen(line.start) : { ok: false, error: 'not text' };
      if (!fen.ok) {
        err(`${where}: bad "start" position (${fen.error})`);
        continue;
      }
    }
    if (!Array.isArray(line.moves) || line.moves.length === 0) {
      err(`${where}: no moves`);
      continue;
    }
    const played = playLine(line);
    for (let i = 0; i < line.moves.length; i++) {
      const m = line.moves[i];
      const label = `${where}, move ${moveLabel(i, m?.san ?? '?', lineStart(line))}`;
      if (i >= played.length) {
        err(`${label}: illegal move`);
        break;
      }
      const key = `${played[i].fenBefore} ${m.san}`;
      const ours = played[i].fenBefore.split(' ')[1] === ourTurn;
      if (isStr(m.text)) textByPosition.set(key, m.text);
      else if (!textByPosition.has(key)) err(`${label}: needs an explanation ("text")`);
      if (isStr(m.hint)) hintByPosition.set(key, m.hint);
      else if (ours && !(line.kind === 'trap' && line.trapFor === 'them') && !hintByPosition.has(key))
        err(`${label}: our move needs a "hint"`);
      for (const a of m.arrows ?? []) {
        if (!SQUARE.test(a.from) || (a.to !== undefined && !SQUARE.test(a.to))) err(`${label}: bad arrow square`);
        if (a.color && !COLORS.includes(a.color)) err(`${label}: arrow colour must be ${COLORS.join(', ')}`);
      }
      for (const [sq, c] of Object.entries(m.highlights ?? {})) {
        if (!SQUARE.test(sq) || !COLORS.includes(c)) err(`${label}: bad highlight ${sq}`);
      }
    }
  }
  return errors;
}

/**
 * For each position + move in a course, the first line (by its place in the
 * course) that gives it a text, and the first that gives it a hint. Built once
 * per course, so playing out every line stays fast however many lines a
 * course has.
 */
type Inherited = { text: Map<string, [number, string]>; hint: Map<string, [number, string]> };
const inheritedCache = new WeakMap<Course, Inherited>();
function inherited(course: Course): Inherited {
  let r = inheritedCache.get(course);
  if (r) return r;
  r = { text: new Map(), hint: new Map() };
  course.lines.forEach((l, i) => {
    const played = playLine(l);
    l.moves.forEach((m, j) => {
      if (j >= played.length) return;
      const key = `${played[j].fenBefore} ${m.san}`;
      if (m.text && !r!.text.has(key)) r!.text.set(key, [i, m.text]);
      if (m.hint && !r!.hint.has(key)) r!.hint.set(key, [i, m.hint]);
    });
  });
  inheritedCache.set(course, r);
  return r;
}

/** Plays out a line, filling in inherited texts. Assumes the course is valid. */
export function resolveLine(course: Course, line: CourseLine): ResolvedMove[] {
  // Texts from earlier lines, for moves this line repeats without its own text.
  const index = course.lines.indexOf(line);
  const { text: texts, hint: hints } = inherited(course);
  const earlier = (entry: [number, string] | undefined) =>
    entry && (index < 0 || entry[0] < index) ? entry[1] : undefined;
  const played = playLine(line);
  const ourTurn = course.side === 'white' ? 'w' : 'b';
  return line.moves.map((m, i) => {
    const p = played[i];
    const key = `${p.fenBefore} ${m.san}`;
    const ours = p.fenBefore.split(' ')[1] === ourTurn;
    return {
      san: p.san,
      from: p.from,
      to: p.to,
      fenBefore: p.fenBefore,
      fenAfter: p.fenAfter,
      text: m.text ?? earlier(texts.get(key)) ?? '',
      hint: ours ? (m.hint ?? earlier(hints.get(key)) ?? '') : '',
      ours,
      mistake: !!m.mistake,
      arrows: m.arrows ?? [],
      highlights: m.highlights ?? {},
    };
  });
}

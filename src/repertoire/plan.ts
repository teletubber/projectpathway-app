// Works out what to study for the openings in My Repertoire: one move of ours
// per position, and the opponent's replies in the order the player will meet
// them. No React here, so the tests can use it.
import { isOpeningCourse } from '../courses/sections';
import type { Course, CourseLine } from '../courses/types';
import { playLine, START_FEN, type PlayedMove } from '../courses/validate';
import { isMasteredLine, lineRecord, lineKeys, isLearned, PERFECTS_FOR_MASTERY, practicable, type Progress } from '../practice/progress';
import type { SessionItem } from '../practice/session';
import type { Odds } from './odds';

export type Slot = 'white' | 'e4' | 'd4';
export const SLOTS: { id: Slot; title: string; games: string }[] = [
  { id: 'white', title: 'Playing White', games: 'games as White' },
  { id: 'e4', title: 'Facing 1.e4', games: 'games against 1.e4' },
  { id: 'd4', title: 'Facing 1.d4', games: 'games against 1.d4' },
];

export interface Pick {
  courseId: string;
  /** How many lines to study. */
  size: number;
  /** Our move in positions where the player chose another than the course's first: position → move. */
  choices: Record<string, string>;
}

export const START_SIZE = 8;
export const SIZE_STEP = 5;

export interface Repertoire {
  picks: Pick[];
  /** Practice asks only lines of the repertoire. */
  only: boolean;
}

/** Reads the saved file; null when it can't be used. */
export function checkRepertoire(v: unknown): Repertoire | null {
  const r = v as Partial<Repertoire> | null;
  if (!r || !Array.isArray(r.picks)) return null;
  const picks = r.picks
    .filter((p) => p && typeof p.courseId === 'string')
    .map((p) => ({
      courseId: p.courseId,
      size: Number.isInteger(p.size) && p.size > 0 ? p.size : START_SIZE,
      choices: p.choices && typeof p.choices === 'object' && !Array.isArray(p.choices) ? p.choices : {},
    }));
  return { picks, only: r.only === true };
}

/** A move that isn't in the list was played less often than this (see tools/build-odds.mts). */
const RARE = 0.0025;

const key = (fen: string) => fen.split(' ').slice(0, 4).join(' ');
const START = key(START_FEN);

/** Where a course belongs; null for courses that fit none of the three (1.c4 and so on as Black). */
export function slotOf(course: Course): Slot | null {
  if (!isOpeningCourse(course) || !course.lines.some(practicable)) return null;
  if (course.side === 'white') return 'white';
  const first = course.lines[0].moves[0]?.san;
  return first === 'e4' || first === 'd4' ? first : null;
}

// ---------- what a course plays ----------

interface Step extends PlayedMove {
  at: string;
  ours: boolean;
}
interface Book {
  /** The lines to practice, the ones we'd rather not play last. */
  lines: { line: CourseLine; steps: Step[] }[];
  /** Position → the moves the course plays there, best first. */
  moves: Map<string, { san: string; after: string; ours: boolean; line: CourseLine; bad: boolean }[]>;
}

const books = new WeakMap<Course, Book>();
function bookOf(course: Course): Book {
  const known = books.get(course);
  if (known) return known;
  const bad = (l: CourseLine) => (l.verdict === 'bad-for-us' ? 1 : 0);
  const lines = course.lines
    .filter(practicable)
    .sort((a, b) => bad(a) - bad(b))
    .map((line) => ({
      line,
      steps: playLine(line).map((m) => ({ ...m, at: key(m.fenBefore), ours: (m.fenBefore.split(' ')[1] === 'w') === (course.side === 'white') })),
    }));
  const moves: Book['moves'] = new Map();
  for (const { line, steps } of lines) {
    for (const s of steps) {
      const here = moves.get(s.at) ?? [];
      if (!here.some((m) => m.san === s.san)) here.push({ san: s.san, after: s.fenAfter, ours: s.ours, line, bad: !!bad(line) });
      moves.set(s.at, here);
    }
  }
  const book = { lines, moves };
  books.set(course, book);
  return book;
}

/** Our move in a position: the player's choice, or the course's first. */
function ourMove(book: Book, pick: Pick, at: string): string | undefined {
  const here = book.moves.get(at);
  return (here?.find((m) => m.san === pick.choices[at]) ?? here?.[0])?.san;
}

/** The lines that never play another move of ours than the chosen one. */
function ourLines(book: Book, pick: Pick) {
  const fit = book.lines.filter(({ steps }) => steps.every((s) => !s.ours || ourMove(book, pick, s.at) === s.san));
  return fit.length ? fit : book.lines.slice(0, 1);
}

/** How often the opponent plays this move here, from 0 to 1. */
function shareOf(odds: Odds, book: Book, at: string, san: string): number {
  const here = odds.get(at);
  // Too few games to say: every reply in the course, and one that isn't, are as likely.
  if (!here) return 1 / ((book.moves.get(at)?.length ?? 1) + 1);
  const n = here.moves.get(san);
  return n ? n / here.total : RARE;
}

/** Share of all games in which the slot's situation comes up. */
function slotShare(odds: Odds, slot: Slot): number {
  const first = odds.get(START);
  return slot === 'white' || !first ? 1 : (first.moves.get(slot) ?? first.total) / first.total;
}

// ---------- the study plan ----------

export interface PlanLine {
  course: Course;
  line: CourseLine;
  /** How often the player gets to what is new in this line, among games of its slot. Missing for the first line. */
  chance?: number;
}

/**
 * Every line of the opening that fits the player's choices, most useful first:
 * the main line, then each time the line whose new reply comes up most often.
 */
export function rankLines(course: Course, pick: Pick, odds: Odds): PlanLine[] {
  const book = bookOf(course);
  const slot = slotOf(course) ?? 'white';
  const base = slotShare(odds, slot);
  const left = ourLines(book, pick).map(({ line, steps }) => {
    let reach = 1;
    const replies = steps.filter((s) => !s.ours).map((s) => ({ edge: `${s.at}|${s.san}`, reach: (reach *= shareOf(odds, book, s.at, s.san)) }));
    return { line, steps, replies };
  });
  const covered = new Set<string>();
  const out: PlanLine[] = [];
  // Start with the main line, or the line that shows most of the player's own choices.
  const own = (l: (typeof left)[number]) => l.steps.filter((x) => pick.choices[x.at] === x.san).length;
  while (left.length) {
    let best = out.length ? 0 : left.reduce((b, l, i) => (own(l) > own(left[b]) ? i : b), 0);
    let bestNew = -1;
    if (out.length) {
      left.forEach((l, i) => {
        const fresh = l.replies.find((r) => !covered.has(r.edge))?.reach ?? 0;
        // On a tie the course's own order decides.
        if (fresh > bestNew) {
          best = i;
          bestNew = fresh;
        }
      });
    }
    const [next] = left.splice(best, 1);
    next.replies.forEach((r) => covered.add(r.edge));
    out.push({ course, line: next.line, ...(bestNew > 0 ? { chance: Math.min(1, bestNew / base) } : {}) });
  }
  return out;
}

export const studyLines = (course: Course, pick: Pick, odds: Odds) => rankLines(course, pick, odds).slice(0, pick.size);

/** The study plans of all openings as one list, taking turns so no opening waits for another. */
export function planItems(plans: PlanLine[][]): SessionItem[] {
  const out: SessionItem[] = [];
  for (let i = 0; plans.some((p) => i < p.length); i++) {
    for (const p of plans) if (p[i]) out.push({ course: p[i].course, line: p[i].line });
  }
  return out;
}

export interface PlanStats {
  lines: number;
  learned: number;
  mastered: number;
  /** Share of the Perfects needed to master every line, from 0 to 1. */
  share: number;
  /** The first line that isn't learned yet, else the first that isn't mastered. */
  next?: PlanLine;
}

export const isLearnedLine = (p: Progress, course: Course, line: CourseLine) => lineKeys(course, line).every((k) => isLearned(p.cards[k]));

export function planStats(p: Progress, plan: PlanLine[]): PlanStats {
  const record = (l: PlanLine) => lineRecord(p, l.course.id, l.line.id);
  const mastered = plan.filter((l) => isMasteredLine(record(l)));
  const learned = plan.filter((l) => isMasteredLine(record(l)) || isLearnedLine(p, l.course, l.line));
  const perfects = plan.reduce((sum, l) => sum + Math.min(PERFECTS_FOR_MASTERY, record(l)?.perfects ?? 0), 0);
  return {
    lines: plan.length,
    learned: learned.length,
    mastered: mastered.length,
    share: plan.length ? perfects / (PERFECTS_FOR_MASTERY * plan.length) : 0,
    next: plan.find((l) => !learned.includes(l)) ?? plan.find((l) => !mastered.includes(l)),
  };
}

// ---------- the player's own choices ----------

export interface Choice {
  at: string;
  /** The moves up to here. */
  before: string[];
  options: { san: string; after: string; line: CourseLine }[];
  chosen: string;
}

const MAX_CHOICES = 4;
/** Choices that come up less often than this (in games of the slot) aren't offered. */
const MIN_CHOICE = 0.02;

/** Positions where the course teaches several moves for us, the most common first. */
export function choicesOf(course: Course, pick: Pick, odds: Odds): Choice[] {
  const book = bookOf(course);
  const base = slotShare(odds, slotOf(course) ?? 'white');
  const found = new Map<string, Choice & { reach: number }>();
  for (const { steps } of ourLines(book, pick)) {
    let reach = 1 / base;
    steps.forEach((s, i) => {
      if (!s.ours) {
        reach *= shareOf(odds, book, s.at, s.san);
        return;
      }
      const options = book.moves.get(s.at)!.filter((m) => !m.bad || m.san === s.san);
      if (options.length < 2 || reach < MIN_CHOICE || found.has(s.at)) return;
      found.set(s.at, { at: s.at, before: steps.slice(0, i).map((x) => x.san), options, chosen: s.san, reach });
    });
  }
  return [...found.values()]
    .sort((a, b) => b.reach - a.reach)
    .slice(0, MAX_CHOICES)
    .sort((a, b) => a.before.length - b.before.length);
}

// ---------- replies nothing covers yet ----------

export interface Gap {
  /** The moves up to and including the reply. */
  moves: string[];
  /** How often it comes up, among games of the slot. */
  chance: number;
  /** The course that answers it. */
  course: Course;
}

/** Only the first moves decide which opening it is. */
const GAP_PLIES = 6;
const MIN_GAP = 0.04;

/** Common replies in the slot that none of the chosen openings answers, with a course that does. */
export function gapsOf(
  picks: { course: Course; pick: Pick }[],
  courses: Course[],
  odds: Odds,
  /** Courses to suggest first when they have an answer. */
  preferred: string[] = [],
): Gap[] {
  if (!picks.length) return [];
  const slot = slotOf(picks[0].course)!;
  const base = slotShare(odds, slot);
  const answered = new Set<string>();
  const played = picks.map(({ course, pick }) => ourLines(bookOf(course), pick).map((l) => l.steps));
  for (const lines of played) for (const steps of lines) for (const s of steps) if (!s.ours) answered.add(`${s.at}|${s.san}`);
  // As Black, the slot already says what White's first move is.
  if (slot !== 'white') for (const san of odds.get(START)?.moves.keys() ?? []) answered.add(`${START}|${san}`);

  const others = courses.filter((c) => slotOf(c) === slot && !picks.some((p) => p.course === c));
  const byCourse = new Map<Course, Gap>();
  const seen = new Set<string>();
  picks.forEach(({ course }, i) => {
    for (const steps of played[i]) {
      let reach = 1 / base;
      for (let ply = 0; ply < Math.min(GAP_PLIES, steps.length); ply++) {
        const s = steps[ply];
        if (s.ours) continue;
        const here = odds.get(s.at);
        if (here && !seen.has(s.at)) {
          seen.add(s.at);
          for (const [san, n] of here.moves) {
            const chance = (reach * n) / here.total;
            if (chance < MIN_GAP || answered.has(`${s.at}|${san}`)) continue;
            const answer = others
              .map((c) => ({ c, n: bookOf(c).lines.filter((l) => l.steps.some((x) => x.at === s.at && x.san === san)).length }))
              .map(({ c, n }) => ({ c, n: n && preferred.includes(c.id) ? n + 10000 : n }))
              .reduce<{ c: Course; n: number } | null>((a, b) => (b.n > (a?.n ?? 0) ? b : a), null)?.c;
            if (!answer) continue;
            const known = byCourse.get(answer);
            if (!known || known.chance < chance) {
              byCourse.set(answer, { moves: [...steps.slice(0, ply).map((x) => x.san), san], chance, course: answer });
            }
          }
        }
        reach *= shareOf(odds, bookOf(course), s.at, s.san);
      }
    }
  });
  return [...byCourse.values()].sort((a, b) => b.chance - a.chance);
}

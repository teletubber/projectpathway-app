// Practice progress: one "card" per position where the player has to find
// the course move, scheduled with simple Leitner boxes (spaced repetition).
// Saved to progress.json in the app's data folder (see electron/main.cjs);
// falls back to localStorage when run in a plain browser during development.
import { useSyncExternalStore } from 'react';
import type { Course, CourseLine } from '../courses/types';
import { resolveLine, type ResolvedMove } from '../courses/validate';
import { applyRenames } from './renames';

/** Days until the next review for each box. Box 0 = never answered. */
export const INTERVALS = [0, 1, 3, 7, 14, 30, 60];
export const MAX_BOX = INTERVALS.length - 1;

export interface Card {
  box: number;
  /** Next review date, YYYY-MM-DD (local time). */
  due: string;
  right: number;
  wrong: number;
  /** Last day this position was answered. */
  last: string;
  /** True after a wrong answer, until the next right one. */
  lapsed: boolean;
}

export interface Progress {
  version: 1;
  cards: Record<string, Card>;
  courses: Record<string, { lastStudied: string }>;
  /** Every day (YYYY-MM-DD) the player practiced, for the streak. */
  days?: string[];
  /** Lines played to the end, by "courseId|lineId" (course screen and Practice). */
  lines?: Record<string, LineRecord>;
  /** How many times a dusty crown was cleaned by practicing again. */
  dustOffs?: number;
  /** Built-in courses mastered at some point. They stay mastered when an update adds lines. */
  mastered?: string[];
  /** Achievements unlocked, with the day. They stay unlocked whatever changes later. */
  earned?: Record<string, string>;
  /** Bouts finished in The Dojo (src/dojo/), with the lines they ended in by "courseId|lineId". */
  dojo?: { bouts: number; perfects: number; lines: Record<string, { done: number; perfects: number }> };
}

export interface LineRecord {
  /** Times the line was played to the end. */
  done: number;
  /** Times it was finished with no wrong move (and without asking to be shown the move). */
  perfects: number;
  first: string;
  last: string;
}

const EMPTY: Progress = { version: 1, cards: {}, courses: {} };

// ---------- dates ----------

const pad = (n: number) => String(n).padStart(2, '0');
const fmt = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function today(): string {
  return fmt(new Date());
}

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return fmt(new Date(y, m - 1, d + n));
}

/** "today", "tomorrow", "in 3 days", or a date. */
export function describeDay(day: string, now = today()): string {
  if (day <= now) return 'today';
  if (day === addDays(now, 1)) return 'tomorrow';
  for (let n = 2; n <= 13; n++) if (day === addDays(now, n)) return `in ${n} days`;
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
}

// ---------- cards ----------

/** Lines the player plays (traps to avoid are only watched). */
export const practicable = (line: CourseLine) => !(line.kind === 'trap' && line.trapFor === 'them');

/** One card per position + move; the same position in two lines is one card. */
export function cardKey(course: Course, m: ResolvedMove): string {
  return `${course.id}|${m.fenBefore.split(' ').slice(0, 4).join(' ')}|${m.san}`;
}

const resolvedCache = new WeakMap<CourseLine, ResolvedMove[]>();
export function resolved(course: Course, line: CourseLine): ResolvedMove[] {
  let r = resolvedCache.get(line);
  if (!r) resolvedCache.set(line, (r = resolveLine(course, line)));
  return r;
}

/** The card keys of a line, in order, without repeats. */
export function lineKeys(course: Course, line: CourseLine): string[] {
  return [...new Set(resolved(course, line).filter((m) => m.ours).map((m) => cardKey(course, m)))];
}

const keysCache = new WeakMap<Course, string[]>();
export function courseKeys(course: Course): string[] {
  let k = keysCache.get(course);
  if (!k) keysCache.set(course, (k = [...new Set(course.lines.filter(practicable).flatMap((l) => lineKeys(course, l)))]));
  return k;
}

export const isDue = (card: Card | undefined, day: string) => !!card && card.due <= day;
export const isLearned = (card: Card | undefined) => !!card && card.right > 0 && !card.lapsed;

export interface Counts {
  /** Positions seen before and due for review. */
  due: number;
  /** Positions never answered. */
  fresh: number;
}

export function countKeys(p: Progress, keys: string[], day: string): Counts {
  let due = 0;
  let fresh = 0;
  for (const k of keys) {
    const c = p.cards[k];
    if (!c) fresh++;
    else if (c.due <= day) due++;
  }
  return { due, fresh };
}

export interface CourseStats extends Counts {
  lines: number;
  linesLearned: number;
  positions: number;
  positionsLearned: number;
  /** Share of answers that were right, or undefined before the first answer. */
  accuracy?: number;
  lastStudied?: string;
  started: boolean;
  /** The next day something is due, if nothing is due today. */
  nextDue?: string;
}

export function courseStats(p: Progress, course: Course, day = today()): CourseStats {
  const lines = course.lines.filter(practicable);
  const keys = courseKeys(course);
  let right = 0;
  let wrong = 0;
  let nextDue: string | undefined;
  for (const k of keys) {
    const c = p.cards[k];
    if (!c) continue;
    right += c.right;
    wrong += c.wrong;
    if (c.due > day && (!nextDue || c.due < nextDue)) nextDue = c.due;
  }
  return {
    ...countKeys(p, keys, day),
    lines: lines.length,
    linesLearned: lines.filter((l) => lineKeys(course, l).every((k) => isLearned(p.cards[k]))).length,
    positions: keys.length,
    positionsLearned: keys.filter((k) => isLearned(p.cards[k])).length,
    accuracy: right + wrong ? right / (right + wrong) : undefined,
    lastStudied: p.courses[course.id]?.lastStudied,
    started: keys.some((k) => p.cards[k]),
    nextDue,
  };
}

export type Result = 'right' | 'hint' | 'wrong';

/**
 * Records an answer. Right: up one box (back to box 1 if it was missed
 * earlier today). Hint used: stays in its box and comes back tomorrow.
 * Wrong: back to box 1 and due again today, so it is asked again.
 */
export function grade(p: Progress, courseId: string, key: string, result: Result, day = today()) {
  const c: Card = p.cards[key] ?? { box: 0, due: day, right: 0, wrong: 0, last: day, lapsed: false };
  if (result === 'wrong') {
    c.box = 1;
    c.due = day;
    c.wrong++;
    c.lapsed = true;
  } else if (result === 'hint') {
    c.box = Math.max(1, c.box);
    c.due = addDays(day, 1);
  } else {
    c.box = c.lapsed && c.last === day ? 1 : Math.min(c.box + 1, MAX_BOX);
    c.due = addDays(day, INTERVALS[c.box]);
    c.right++;
    c.lapsed = false;
  }
  c.last = day;
  p.cards[key] = c;
  p.courses[courseId] = { lastStudied: day };
  markDay(p, day);
}

function markDay(p: Progress, day: string) {
  const days = p.days ?? practiceDays(p);
  if (!days.includes(day)) days.push(day);
  p.days = days;
}

// ---------- lines, Perfects and mastery ----------

/** Perfects needed to master a line. */
export const PERFECTS_FOR_MASTERY = 10;
/** A mastered course gets a dusty crown after this many months without practice. */
export const DUST_MONTHS = 3;

export const lineKey = (courseId: string, lineId: string) => `${courseId}|${lineId}`;

/** Lines that count toward mastery: every line the player plays (traps to avoid are only watched). */
export const masteryLines = (course: Course) => course.lines.filter(practicable);

export function lineRecord(p: Progress, courseId: string, lineId: string): LineRecord | undefined {
  return p.lines?.[lineKey(courseId, lineId)];
}

export const isMasteredLine = (r: LineRecord | undefined) => !!r && r.perfects >= PERFECTS_FOR_MASTERY;

export function isMasteredCourse(p: Progress, course: Course): boolean {
  return !!p.mastered?.includes(course.id) || hasMasteredEveryLine(p, course);
}

/** Every line the course has right now is mastered. */
export function hasMasteredEveryLine(p: Progress, course: Course): boolean {
  const lines = masteryLines(course);
  return lines.length > 0 && lines.every((l) => isMasteredLine(lineRecord(p, course.id, l.id)));
}

/** The last day any line of the course was played or practiced. */
export function lastPracticed(p: Progress, course: Course): string | undefined {
  let last = p.courses[course.id]?.lastStudied;
  for (const l of course.lines) {
    const r = lineRecord(p, course.id, l.id);
    if (r && (!last || r.last > last)) last = r.last;
  }
  return last;
}

export function addMonths(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return fmt(new Date(y, m - 1 + n, d));
}

export type Crown = 'none' | 'shiny' | 'dusty';

/** The course's crown: shiny when mastered, dusty after 3 months without practice. */
export function crownOf(p: Progress, course: Course, dust = true, day = today()): Crown {
  if (!isMasteredCourse(p, course)) return 'none';
  const last = lastPracticed(p, course);
  return dust && last && last < addMonths(day, -DUST_MONTHS) ? 'dusty' : 'shiny';
}

/**
 * Records a line played to the end. Counts toward the streak; a Perfect
 * counts toward mastering the line. Cleaning a dusty crown is counted too.
 */
export function recordLine(p: Progress, course: Course, lineId: string, perfect: boolean, day = today()) {
  if (crownOf(p, course, true, day) === 'dusty') p.dustOffs = (p.dustOffs ?? 0) + 1;
  const lines = (p.lines ??= {});
  const key = lineKey(course.id, lineId);
  const r = lines[key] ?? { done: 0, perfects: 0, first: day, last: day };
  r.done++;
  if (perfect) r.perfects++;
  r.last = day;
  lines[key] = r;
  p.courses[course.id] = { lastStudied: day };
  markDay(p, day);
}

// ---------- the streak ----------

/** The days the player practiced. Older progress files have no list: rebuild it from the cards. */
export function practiceDays(p: Progress): string[] {
  if (p.days) return [...p.days];
  const set = new Set<string>();
  for (const c of Object.values(p.cards)) set.add(c.last);
  for (const c of Object.values(p.courses)) set.add(c.lastStudied);
  return [...set].sort();
}

export interface Streak {
  /** Days in a row with practice, up to today (or up to yesterday if not yet today). */
  count: number;
  /** True when the player has practiced today. */
  today: boolean;
}

/**
 * The practice streak. It still counts until the end of the day after the
 * last practice, so it doesn't drop to 0 overnight; the flame is lit only
 * once the player has practiced today.
 */
export function streakOf(p: Progress, day = today()): Streak {
  const days = new Set(practiceDays(p));
  const done = days.has(day);
  let d = done ? day : addDays(day, -1);
  let count = 0;
  while (days.has(d)) {
    count++;
    d = addDays(d, -1);
  }
  return { count, today: done };
}

// ---------- the store ----------

const LS_KEY = 'pathway.progress';

function load(): Progress {
  if (typeof window === 'undefined') return EMPTY; // tests run outside the app
  try {
    const text = window.pathway?.progress ? window.pathway.progress.load() : localStorage.getItem(LS_KEY);
    if (!text) return EMPTY;
    const p = JSON.parse(text) as Progress;
    if (p && p.version === 1 && p.cards && p.courses) return applyRenames(p);
  } catch (err) {
    console.error('Could not read progress:', err);
  }
  return EMPTY;
}

let state: Progress = load();
const listeners = new Set<() => void>();

export function getProgress(): Progress {
  return state;
}

/** Changes the progress, saves it, and updates every screen that shows it. */
export function updateProgress(change: (p: Progress) => void) {
  const next: Progress = structuredClone(state);
  change(next);
  state = next;
  const text = JSON.stringify(state);
  if (window.pathway?.progress) window.pathway.progress.save(text);
  else localStorage.setItem(LS_KEY, text);
  listeners.forEach((l) => l());
}

/** Practice outside the courses (puzzles) counts for the streak too. */
export function recordPracticeDay(day = today()) {
  if (!state.days?.includes(day)) updateProgress((p) => markDay(p, day));
}

export function useProgress(): Progress {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

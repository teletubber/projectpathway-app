// The Dojo: a bout against a bot that only plays lines the player has
// mastered, without saying which. Nothing here knows about the screen.
//
// A bout isn't tied to one line. At every position, any mastered line that
// goes through it counts, so a player who has mastered both 1.e4 and 1.d4
// openings may start with either, and a transposition is never "wrong".
import { isOpeningCourse } from '../courses/sections';
import type { Course, CourseLine } from '../courses/types';
import { playLine, type ResolvedMove } from '../courses/validate';
import { isMasteredLine, lineKey, lineRecord, masteryLines, recordLine, resolved, today, type Progress } from '../practice/progress';

export type Side = 'white' | 'black';

export interface DojoLine {
  course: Course;
  line: CourseLine;
  moves: ResolvedMove[];
}

/** Every opening line the player has mastered, for one side. Midgames and endgames start from set positions, so they aren't in the Dojo. */
export function masteredLines(p: Progress, courses: Course[], side: Side): DojoLine[] {
  return courses
    .filter((c) => c.side === side && isOpeningCourse(c))
    .flatMap((course) =>
      masteryLines(course)
        .filter((line) => isMasteredLine(lineRecord(p, course.id, line.id)))
        .map((line) => ({ course, line, moves: resolved(course, line) })),
    );
}

const positionKey = (fen: string) => fen.split(' ').slice(0, 4).join(' ');

/** The mastered lines that go through this position after `ply` moves and still have a move to play. */
export function linesThrough(pool: DojoLine[], fen: string, ply: number): DojoLine[] {
  const key = positionKey(fen);
  return pool.filter((l) => l.moves[ply] && positionKey(l.moves[ply].fenBefore) === key);
}

/** The different moves those lines play here. */
export function movesHere(lines: DojoLine[], ply: number): ResolvedMove[] {
  const seen = new Map<string, ResolvedMove>();
  for (const l of lines) if (!seen.has(l.moves[ply].san)) seen.set(l.moves[ply].san, l.moves[ply]);
  return [...seen.values()];
}

const dojoPerfects = (p: Progress, l: DojoLine) => p.dojo?.lines[lineKey(l.course.id, l.line.id)]?.perfects ?? 0;

function weighted<T>(items: T[], weight: (x: T) => number, random: () => number): T {
  let left = random() * items.reduce((n, x) => n + weight(x), 0);
  for (const x of items) {
    left -= weight(x);
    if (left < 0) return x;
  }
  return items[items.length - 1];
}

/**
 * The bot's move: a random course first (so a course with 100 mastered lines
 * doesn't drown out the others), then one of its lines. What the player has
 * beaten least often in the Dojo comes up more.
 */
export function botMove(lines: DojoLine[], ply: number, p: Progress, random: () => number = Math.random): ResolvedMove {
  const byCourse = new Map<string, DojoLine[]>();
  for (const l of lines) byCourse.set(l.course.id, [...(byCourse.get(l.course.id) ?? []), l]);
  const perfects = (ls: DojoLine[]) => ls.reduce((n, l) => n + dojoPerfects(p, l), 0);
  const course = weighted([...byCourse.values()], (ls) => 1 / (1 + perfects(ls)), random);
  return weighted(course, (l) => 1 / (1 + dojoPerfects(p, l)), random).moves[ply];
}

/**
 * A move from a course the player hasn't mastered yet. It isn't in the bout,
 * but it's sound knowledge, so it doesn't cost the Perfect.
 */
export function isCourseMove(courses: Course[], side: Side, fen: string, ply: number, from: string, to: string): boolean {
  const key = positionKey(fen);
  return courses.some(
    (c) =>
      c.side === side &&
      isOpeningCourse(c) &&
      masteryLines(c).some((l) => {
        if (l.moves[ply]?.mistake) return false;
        const m = playLine(l)[ply];
        return !!m && m.from === from && m.to === to && positionKey(m.fenBefore) === key;
      }),
  );
}

/** The mastered lines that end in the bout's final position. */
export function finishedLines(pool: DojoLine[], played: ResolvedMove[]): DojoLine[] {
  const last = played[played.length - 1];
  if (!last) return [];
  const key = positionKey(last.fenAfter);
  return pool.filter((l) => l.moves.length === played.length && positionKey(l.moves[l.moves.length - 1].fenAfter) === key);
}

/** Saves a finished bout. It also counts as playing the line, for the streak and dusty crowns. */
export function recordBout(p: Progress, finished: DojoLine[], perfect: boolean, day = today()) {
  if (!finished.length) return;
  const dojo = (p.dojo ??= { bouts: 0, perfects: 0, lines: {} });
  dojo.bouts++;
  if (perfect) dojo.perfects++;
  for (const l of finished) {
    const r = (dojo.lines[lineKey(l.course.id, l.line.id)] ??= { done: 0, perfects: 0 });
    r.done++;
    if (perfect) r.perfects++;
  }
  recordLine(p, finished[0].course, finished[0].line.id, perfect, day);
}

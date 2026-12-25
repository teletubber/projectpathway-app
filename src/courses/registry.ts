// Loads every course file from the courses/ folder at build time and checks
// it. Broken files are skipped (and listed in the console) so one bad file
// can't break the app; the accuracy check catches them before release.
import { LINKED_COURSES } from './linked';
import { inLibraryOrder, isOpeningCourse } from './sections';
import type { Course, CourseLine } from './types';
import { playLine, validateCourse } from './validate';

const files = import.meta.glob<Course>('../../courses/*.json', { eager: true, import: 'default' });

const loaded: Course[] = [];
export const brokenCourses: { file: string; errors: string[] }[] = [];

for (const [path, course] of Object.entries(files)) {
  const file = path.split('/').pop()!;
  const errors = validateCourse(course, file.replace(/\.json$/, ''));
  if (errors.length) {
    brokenCourses.push({ file, errors });
    console.error(`Course ${file} skipped:`, errors);
  } else {
    loaded.push(course);
  }
}

/** Every built-in course: openings, then midgames, then endgames. */
export const courses: Course[] = inLibraryOrder(loaded);

// An opening can have two courses: one for each side (for example the
// Italian Game for White, and how to meet it as Black). White comes first.
const byOpening = new Map<string, Course[]>();
for (const c of courses.filter(isOpeningCourse)) byOpening.set(c.opening, [...(byOpening.get(c.opening) ?? []), c]);
for (const list of byOpening.values()) list.sort((a, b) => (a.side === b.side ? 0 : a.side === 'white' ? -1 : 1));

/** The courses attached to exactly this library node (by its full Lichess name), White's first. */
export function ownCoursesFor(fullName: string): Course[] {
  return byOpening.get(fullName) ?? [];
}

const shown = new Map<string, Course[]>();

/** The courses to show for a library node: its own, plus those that belong to it under another name (see linked.ts). */
export function coursesFor(fullName: string): Course[] {
  const ids = LINKED_COURSES[fullName];
  if (!ids) return ownCoursesFor(fullName);
  let list = shown.get(fullName);
  if (!list) {
    const own = ownCoursesFor(fullName);
    const linked = ids.map((id) => courses.find((c) => c.id === id)).filter((c): c is Course => !!c && !own.includes(c));
    list = [...own, ...linked].sort((a, b) => (a.side === b.side ? 0 : a.side === 'white' ? -1 : 1));
    shown.set(fullName, list);
  }
  return list;
}

/** The sides that have a course for this opening. */
export function courseSidesFor(fullName: string): ('white' | 'black')[] {
  return [...new Set(coursesFor(fullName).map((c) => c.side))];
}

// ---- Variations covered inside a course ------------------------------------
// A course for "Italian Game" also teaches "Italian Game: Evans Gambit" and
// many other variations below it. A library node counts as covered when a
// line of such a course passes through the node's position (any move order).

export interface Coverage {
  course: Course;
  line: CourseLine;
  /** True when the course is for a different opening and reaches this variation by transposition. */
  elsewhere?: boolean;
}

const positionKey = (fen: string) => fen.split(' ').slice(0, 4).join(' ');
let byPosition: Map<string, Coverage[]> | null = null;

function positions(): Map<string, Coverage[]> {
  if (byPosition) return byPosition;
  byPosition = new Map();
  for (const course of courses.filter(isOpeningCourse)) {
    for (const line of course.lines) {
      for (const m of playLine(line)) {
        const key = positionKey(m.fenAfter);
        const list = byPosition.get(key) ?? [];
        if (!list.some((c) => c.course === course && c.line === line)) list.push({ course, line });
        byPosition.set(key, list);
      }
    }
  }
  return byPosition;
}

/**
 * Courses (other than the node's own) whose lines reach this variation, one
 * entry per course, with the line that fits best: one named after the
 * variation, else the first line that gets there. Courses for a parent
 * opening come first (so "King's Pawn Game" isn't "covered" by every 1.e4
 * course). Courses for other openings only count for a side that none of those
 * teach, marked `elsewhere` (the variation is reached by transposition).
 */
/** "Queen's Gambit" is a parent of "Queen's Gambit Declined: Orthodox Defense", and so on. */
const isParentName = (parent: string, name: string) =>
  [':', ',', ' Accepted', ' Declined'].some((sep) => name.startsWith(parent + sep));

export function coverageFor(fullName: string, fens: string[]): Coverage[] {
  const found = fens.flatMap((f) => positions().get(positionKey(f)) ?? []);
  const pick = (keep: (c: Course) => boolean, elsewhere: boolean) => {
    const out: Coverage[] = [];
    for (const course of courses) {
      if (!keep(course)) continue;
      const hits = found.filter((c) => c.course === course);
      if (!hits.length) continue;
      const named = hits.find((c) => c.line.opening === fullName);
      const first = course.lines.find((l) => hits.some((h) => h.line === l))!;
      out.push({ ...(named ?? { course, line: first }), ...(elsewhere ? { elsewhere } : {}) });
    }
    return out.sort((a, b) => (a.course.side === b.course.side ? 0 : a.course.side === 'white' ? -1 : 1));
  };
  const parent = pick((c) => isParentName(c.opening, fullName), false);
  if (!parent.length) return pick((c) => c.opening !== fullName, true).slice(0, 4);
  // Taught for one side only: another opening's course may show the other side.
  const sides = new Set(parent.map((c) => c.course.side));
  if (sides.size > 1) return parent;
  return [...parent, ...pick((c) => c.opening !== fullName && !sides.has(c.side), true).slice(0, 2)];
}

/** The line of a linked course that reaches this node, unless it is the course's main line. */
export function linkedLine(course: Course, fens: string[]): string | undefined {
  const hits = fens.flatMap((f) => positions().get(positionKey(f)) ?? []);
  const line = course.lines.find((l) => hits.some((h) => h.line === l));
  return line && line !== course.lines[0] ? line.id : undefined;
}

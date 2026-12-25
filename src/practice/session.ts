// Picks which lines to practice in one sitting.
import type { Course, CourseLine } from '../courses/types';
import { countKeys, lineKeys, practicable, type Progress } from './progress';

export interface SessionItem {
  course: Course;
  line: CourseLine;
}

/** New lines added per sitting, so learning stays manageable. */
export const NEW_LINES_PER_SESSION = 4;
/** Most lines in one sitting. */
export const MAX_LINES = 12;

/** Whether a line still has a position to ask about (new, or due for review). */
export function hasWork(item: SessionItem, p: Progress, day: string): boolean {
  const c = countKeys(p, lineKeys(item.course, item.line), day);
  return c.due + c.fresh > 0;
}

/**
 * Lines with positions due for review come first, then lines with new
 * positions (in course order, main line first), up to the limits above.
 * Positions shared by several lines (like 1.e4) are covered once: a line is
 * only picked if it adds a position the lines before it don't have.
 * With `everything`, every line is included ("practice anyway").
 */
export function buildSession(courses: Course[], p: Progress, day: string, everything = false): SessionItem[] {
  return sessionFrom(
    courses.flatMap((course) => course.lines.filter(practicable).map((line) => ({ course, line }))),
    p, day, everything,
  );
}

/** The same for a list of lines, in the order they should be learned. */
export function sessionFrom(all: SessionItem[], p: Progress, day: string, everything = false): SessionItem[] {
  if (everything) return all;

  const covered = new Set<string>();
  const pick = (wanted: (key: string) => boolean, limit: number) => {
    const out: SessionItem[] = [];
    for (const item of all) {
      if (out.length >= limit) break;
      const keys = lineKeys(item.course, item.line).filter(wanted);
      if (keys.some((k) => !covered.has(k))) {
        out.push(item);
        keys.forEach((k) => covered.add(k));
      }
    }
    return out;
  };
  const due = pick((k) => !!p.cards[k] && p.cards[k].due <= day, MAX_LINES);
  const picked = new Set(due);
  const fresh = pick((k) => !p.cards[k], NEW_LINES_PER_SESSION).filter((i) => !picked.has(i));
  return [...due, ...fresh].slice(0, MAX_LINES);
}

// Perfects are saved by course and line id. Those ids must stay the same from
// version to version; when one really has to change, list it here so the
// player's record moves with it. `npm run test-saves` fails if a line that was
// ever released goes missing without an entry.
import type { Progress } from './progress';

/** Old "courseId|lineId" → new "courseId|lineId". */
export const LINE_RENAMES: Record<string, string> = {};

export function applyRenames(p: Progress, renames = LINE_RENAMES): Progress {
  for (const [from, to] of Object.entries(renames)) {
    const bouts = p.dojo?.lines;
    if (bouts?.[from]) {
      const now = bouts[to] ?? { done: 0, perfects: 0 };
      bouts[to] = { done: now.done + bouts[from].done, perfects: now.perfects + bouts[from].perfects };
      delete bouts[from];
    }
    const old = p.lines?.[from];
    if (!p.lines || !old) continue;
    const now = p.lines[to];
    p.lines[to] = now
      ? {
          done: now.done + old.done,
          perfects: now.perfects + old.perfects,
          first: now.first < old.first ? now.first : old.first,
          last: now.last > old.last ? now.last : old.last,
        }
      : old;
    delete p.lines[from];
  }
  return p;
}

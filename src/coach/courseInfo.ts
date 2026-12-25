import type { Course, CourseLine } from '../courses/types';
import { lineStart, moveLabel, type ResolvedMove } from '../courses/validate';
import type { CoachContext } from './prompt';

/** Course explanations sent along with a question: the latest moves'. */
const NOTES = 6;

/** What the coach should know about a course line, `ply` moves in. */
export function courseInfo(course: Course, line: CourseLine, moves: ResolvedMove[], ply: number): Omit<CoachContext, 'history' | 'moves'> {
  return {
    side: course.side,
    course: { title: course.title, summary: course.overview.summary, keyIdeas: course.overview.keyIdeas, line: line.title },
    notes: moves
      .slice(0, ply)
      .map((m, i) => ({ move: `${moveLabel(i, m.san, lineStart(line))}${m.mistake ? ' (a deliberate mistake)' : ''}`, text: m.text }))
      .slice(-NOTES)
      .filter((n) => n.text),
    plans: ply === moves.length ? line.plans : undefined,
  };
}

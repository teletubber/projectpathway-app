// Courses the player makes in the Course Creator. They use the same format as
// the built-in courses and are saved to custom-courses.json in the app's data
// folder. Their ids start with "custom-" so they never clash with ours.
import { Chess } from 'chess.js';
import { courses as builtIn } from '../courses/registry';
import type { Course, CourseLine } from '../courses/types';
import { fileStore } from '../settings/fileStore';

const store = fileStore<Course[]>('custom-courses', [], (v) =>
  Array.isArray(v) ? (v.filter((c) => c && typeof c === 'object' && typeof c.id === 'string' && Array.isArray(c.lines)) as Course[]) : null,
);

export const useCustomCourses = store.use;
export const getCustomCourses = store.get;

export const isCustom = (c: Course) => c.id.startsWith('custom-');

export function newId(prefix: string): string {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function newCourse(): Course {
  return {
    id: newId('custom-'),
    title: 'My new course',
    opening: '',
    side: 'white',
    status: 'ready',
    overview: { summary: '', suits: '', keyIdeas: [] },
    lines: [newLine('main', 'Main line')],
  };
}

export function newLine(kind: CourseLine['kind'], title: string, moves: CourseLine['moves'] = []): CourseLine {
  return {
    id: newId('l'),
    title,
    kind,
    ...(kind === 'trap' ? { trapFor: 'us' as const } : {}),
    moves,
    plans: { us: '', them: '' },
    verdict: 'equal',
  };
}

/** Adds or replaces a course (matched by id) and saves. */
export function saveCustomCourse(course: Course) {
  const list = store.get();
  const i = list.findIndex((c) => c.id === course.id);
  store.set(i < 0 ? [...list, course] : list.map((c, j) => (j === i ? course : c)));
}

export function deleteCustomCourse(id: string) {
  store.set(store.get().filter((c) => c.id !== id));
}

// ---- Ready to study -------------------------------------------------------
// A course in the making can have empty lines or a half-finished line; the
// course and practice screens get a tidy copy with only the lines that work.

const playable = new WeakMap<Course, Course>();

function legalMoves(line: CourseLine): CourseLine['moves'] {
  const chess = new Chess();
  const out: CourseLine['moves'] = [];
  for (const m of line.moves) {
    try {
      chess.move(m.san);
    } catch {
      break;
    }
    out.push(m);
  }
  return out;
}

export function studyable(course: Course): Course {
  let c = playable.get(course);
  if (c) return c;
  const lines = course.lines
    .map((l) => ({
      ...l,
      title: l.title.trim() || 'Untitled line',
      moves: legalMoves(l),
      plans: { us: l.plans.us.trim() || 'Not written yet.', them: l.plans.them.trim() || 'Not written yet.' },
    }))
    .filter((l) => l.moves.length > 0)
    .map((l, i) => (i === 0 ? { ...l, kind: 'main' as const, trapFor: undefined } : l));
  c = { ...course, title: course.title.trim() || 'Untitled course', lines };
  playable.set(course, c);
  return c;
}

/** Custom courses as the course and practice screens see them. */
export function useStudyableCustomCourses(): Course[] {
  return useCustomCourses().map(studyable).filter((c) => c.lines.length > 0);
}

/** Every course: ours, then the player's own. */
export function useAllCourses(): Course[] {
  const custom = useStudyableCustomCourses();
  return custom.length ? [...builtIn, ...custom] : builtIn;
}

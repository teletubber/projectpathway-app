// The three parts of the library. Opening courses are the ones without a
// "section" (the player's own courses count as openings too).
import type { Course } from './types';

export type Section = 'opening' | 'midgame' | 'endgame';

export const SECTIONS: { id: Section; label: string }[] = [
  { id: 'opening', label: 'Openings' },
  { id: 'midgame', label: 'Midgames' },
  { id: 'endgame', label: 'Endgames' },
];

export const sectionOf = (course: Course): Section => course.section ?? 'opening';
export const isOpeningCourse = (course: Course) => !course.section;

/** What stands after a course's title in lists: "for White", "midgame" or "endgame". */
export const courseNote = (course: Course) => course.section ?? `for ${course.side === 'white' ? 'White' : 'Black'}`;

/** Openings first (in the order given), then midgames and endgames in teaching order. */
export function inLibraryOrder(courses: Course[]): Course[] {
  const place = (c: Course) => SECTIONS.findIndex((s) => s.id === sectionOf(c));
  return [...courses].sort((a, b) => place(a) - place(b) || (a.order ?? 0) - (b.order ?? 0));
}

/** Midgame or endgame courses that contain every word of the search, under their topics. */
export function sectionTopics(courses: Course[], section: Section, query = ''): { topic: string; courses: Course[] }[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const topics = new Map<string, Course[]>();
  for (const c of inLibraryOrder(courses)) {
    if (sectionOf(c) !== section) continue;
    const text = [c.title, c.topic, c.overview.summary, ...c.overview.keyIdeas, ...c.lines.map((l) => l.title)].join(' ').toLowerCase();
    if (!words.every((w) => text.includes(w))) continue;
    const topic = c.topic ?? '';
    topics.set(topic, [...(topics.get(topic) ?? []), c]);
  }
  return [...topics].map(([topic, list]) => ({ topic, courses: list }));
}

// The player's repertoire, saved to repertoire.json in the app's data folder.
import { useMemo } from 'react';
import type { Course } from '../courses/types';
import { useAllCourses } from '../custom/customCourses';
import { fileStore } from '../settings/fileStore';
import { useOdds, type Odds } from './odds';
import { checkRepertoire, SIZE_STEP, slotOf, START_SIZE, studyLines, type Pick, type PlanLine, type Repertoire } from './plan';

const store = fileStore<Repertoire>('repertoire', { picks: [], only: false }, checkRepertoire);
export const useRepertoire = store.use;

export const setOnly = (only: boolean) => store.set({ ...store.get(), only });

export function addOpening(courseId: string) {
  const r = store.get();
  if (r.picks.some((p) => p.courseId === courseId)) return;
  // The first opening turns the switch on: that is what a repertoire is for.
  store.set({ picks: [...r.picks, { courseId, size: START_SIZE, choices: {} }], only: r.picks.length ? r.only : true });
}

export function removeOpening(courseId: string) {
  const picks = store.get().picks.filter((p) => p.courseId !== courseId);
  store.set({ picks, only: store.get().only && picks.length > 0 });
}

function change(courseId: string, edit: (p: Pick) => Pick) {
  const r = store.get();
  store.set({ ...r, picks: r.picks.map((p) => (p.courseId === courseId ? edit(p) : p)) });
}
export const resize = (courseId: string, size: number) => change(courseId, (p) => ({ ...p, size: Math.max(SIZE_STEP, size) }));
export const choose = (courseId: string, at: string, san: string) => change(courseId, (p) => ({ ...p, choices: { ...p.choices, [at]: san } }));

export interface OpeningPlan {
  course: Course;
  pick: Pick;
  plan: PlanLine[];
}

/** The openings with their study plans; null while the odds are loading. A deleted custom course is left out. */
export function usePlans(): { openings: OpeningPlan[]; odds: Odds } | null {
  const { picks } = useRepertoire();
  const courses = useAllCourses();
  const odds = useOdds();
  return useMemo(() => {
    if (!odds) return null;
    const openings = picks.flatMap((pick) => {
      const course = courses.find((c) => c.id === pick.courseId);
      return course && slotOf(course) ? [{ course, pick, plan: studyLines(course, pick, odds) }] : [];
    });
    return { openings, odds };
  }, [picks, courses, odds]);
}

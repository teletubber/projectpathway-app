// Finds where a game left the player's courses: the last position a course
// line for their side reaches, and the course line that covers it.
import { isOpeningCourse } from '../courses/sections';
import type { Course, CourseLine } from '../courses/types';
import { playLine, resolveLine } from '../courses/validate';
import type { Side } from './games';

export interface Departure {
  /** Who left: the player, the opponent, or nobody (the course line simply ended). */
  who: 'you' | 'opponent' | 'line-ended';
  /** The move (from 0) that was no longer in a course. */
  ply: number;
  course: Course;
  line: CourseLine;
  /** The course's move at that point, with its explanation. */
  courseMove?: { san: string; text: string };
  /** Whether the player has practiced this course. */
  studied: boolean;
}

/** Openings are over by then; later matches would be accidents. */
const MAX_PLY = 40;
const key = (fen: string) => fen.split(' ').slice(0, 4).join(' ');

export function findDeparture(
  /** Every position of the game, from the start. */
  history: string[],
  moves: string[],
  side: Side,
  courses: Course[],
  studied: (course: Course) => boolean,
  /** The opening's name, to prefer the course that is really about it. */
  opening = '',
): Departure | null {
  const plyOf = new Map<string, number>();
  history.slice(0, MAX_PLY + 1).forEach((fen, i) => {
    if (!plyOf.has(key(fen))) plyOf.set(key(fen), i);
  });

  interface Hit { course: Course; line: CourseLine; at: number; ply: number; shared: number; san: string; mistake: boolean }
  const hits: Hit[] = [];
  let last = -1;
  for (const course of courses) {
    if (course.side !== side || !isOpeningCourse(course)) continue;
    for (const line of course.lines) {
      if (line.kind === 'trap' && line.trapFor === 'them') continue;
      let shared = 0;
      const played = playLine(line);
      for (let at = 0; at < played.length; at++) {
        const ply = plyOf.get(key(played[at].fenBefore));
        if (ply === undefined) continue;
        shared++;
        const mistake = !!line.moves[at].mistake;
        hits.push({ course, line, at, ply, shared, san: played[at].san, mistake });
        if (!mistake && ply < moves.length && moves[ply] === played[at].san) last = Math.max(last, ply);
      }
    }
  }
  if (last < 0) return null;

  const isStudied = new Map<Course, boolean>();
  const score = (h: Hit) => {
    if (!isStudied.has(h.course)) isStudied.set(h.course, studied(h.course));
    const named = opening === h.course.opening || opening.startsWith(`${h.course.opening}:`) || opening.startsWith(`${h.course.opening},`);
    return (isStudied.get(h.course) ? 1000 : 0) + h.shared * 10 + (named ? 25 : 0) + (h.line.kind === 'main' ? 5 : 0) - (h.line.kind === 'trap' ? 5 : 0);
  };
  const pick = (list: Hit[]) => list.reduce<Hit | null>((best, h) => (!best || score(h) > score(best) ? h : best), null);

  const next = last + 1;
  const here = pick(hits.filter((h) => h.ply === next && !h.mistake));
  if (here && next < moves.length) {
    const mover: Side = next % 2 === 0 ? 'white' : 'black';
    return {
      who: mover === side ? 'you' : 'opponent',
      ply: next,
      course: here.course,
      line: here.line,
      courseMove: { san: here.san, text: resolveLine(here.course, here.line)[here.at].text },
      studied: !!isStudied.get(here.course),
    };
  }
  const end = pick(hits.filter((h) => h.ply === last && h.san === moves[last] && !h.mistake))!;
  return { who: 'line-ended', ply: next, course: end.course, line: end.line, studied: !!isStudied.get(end.course) };
}

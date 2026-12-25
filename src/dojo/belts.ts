// The Dojo's belts. Each needs Perfects in the Dojo and a number of different
// openings with at least one Dojo Perfect, so one line played over and over
// never gets past White Belt.
import type { Course } from '../courses/types';
import { lineKey, masteryLines, type Progress } from '../practice/progress';

export interface Belt {
  id: string;
  title: string;
  /** The color of the belt in its picture. */
  color: string;
  perfects: number;
  openings: number;
}

/** Lowest first. The ids are saved in the player's progress: never change them. */
export const BELTS: Belt[] = [
  { id: 'belt-white', title: 'White Belt', color: '#f2f0ea', perfects: 1, openings: 1 },
  { id: 'belt-yellow', title: 'Yellow Belt', color: '#f2cf3b', perfects: 5, openings: 2 },
  { id: 'belt-orange', title: 'Orange Belt', color: '#ee8a2c', perfects: 15, openings: 3 },
  { id: 'belt-green', title: 'Green Belt', color: '#45a862', perfects: 30, openings: 5 },
  { id: 'belt-blue', title: 'Blue Belt', color: '#3f7fd6', perfects: 50, openings: 7 },
  { id: 'belt-purple', title: 'Purple Belt', color: '#8e4fd0', perfects: 75, openings: 9 },
  { id: 'belt-brown', title: 'Brown Belt', color: '#8a5a33', perfects: 110, openings: 12 },
  { id: 'belt-black', title: 'Black Belt', color: '#17171b', perfects: 150, openings: 15 },
  { id: 'belt-ninja', title: 'Ninja', color: '#17171b', perfects: 300, openings: 25 },
];

export interface DojoStats {
  bouts: number;
  perfects: number;
  /** Different openings with at least one Dojo Perfect (both sides of an opening count once). */
  openings: number;
}

export function dojoStats(p: Progress, courses: Course[]): DojoStats {
  const lines = p.dojo?.lines ?? {};
  const openings = new Set(
    courses
      .filter((c) => masteryLines(c).some((l) => lines[lineKey(c.id, l.id)]?.perfects))
      .map((c) => c.opening || c.id),
  );
  return { bouts: p.dojo?.bouts ?? 0, perfects: p.dojo?.perfects ?? 0, openings: openings.size };
}

export const hasBelt = (p: Progress, s: DojoStats, b: Belt) =>
  !!p.earned?.[b.id] || (s.perfects >= b.perfects && s.openings >= b.openings);

/** The highest belt the player has. */
export function currentBelt(p: Progress, courses: Course[]): Belt | undefined {
  const s = dojoStats(p, courses);
  return [...BELTS].reverse().find((b) => hasBelt(p, s, b));
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export const beltDescription = (b: Belt) =>
  b.openings === 1
    ? `Get ${plural(b.perfects, 'Perfect')} in The Dojo.`
    : `Get ${b.perfects} Perfects in The Dojo, across ${b.openings} different openings.`;

/** How far along the player is, one part per requirement. */
export const beltParts = (b: Belt, s: DojoStats) => [
  { label: 'Perfects', have: Math.min(s.perfects, b.perfects), goal: b.perfects },
  { label: 'Openings', have: Math.min(s.openings, b.openings), goal: b.openings },
];

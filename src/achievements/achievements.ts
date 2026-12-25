// Achievements and statistics, worked out from the saved progress. An
// achievement is unlocked as soon as the numbers say so, and is then saved as
// earned, so a later update (new lines in a course, say) can't take it away.
import { isOpeningCourse } from '../courses/sections';
import type { Course, CourseLine } from '../courses/types';
import {
  addDays, hasMasteredEveryLine, isMasteredCourse, isMasteredLine, isLearned, lineRecord, masteryLines, practiceDays, streakOf, today,
  type LineRecord, type Progress,
} from '../practice/progress';
import { BELTS, beltDescription, beltParts, dojoStats, type Belt } from '../dojo/belts';

export interface Achievement {
  id: string;
  icon: string;
  title: string;
  description: string;
  /** Where the player is now, out of `goal`. */
  have: number;
  goal: number;
  /** Achievements with more than one requirement: each one's progress. `have` and `goal` are then the totals. */
  parts?: { label: string; have: number; goal: number }[];
  /** The Dojo's belts. */
  belt?: Belt;
}

interface Played {
  course: Course;
  line: CourseLine;
  record: LineRecord;
}

const LINE_STANDARD = 25;

/** Every line played to the end at least once. */
function playedLines(p: Progress, courses: Course[]): Played[] {
  const out: Played[] = [];
  for (const course of courses) {
    for (const line of course.lines) {
      const record = lineRecord(p, course.id, line.id);
      if (record && record.done > 0) out.push({ course, line, record });
    }
  }
  return out;
}

const nameOf = (x: Played) => [x.line.opening ?? '', x.course.opening];
const inFamily = (prefix: string) => (x: Played) => nameOf(x).some((n) => n.startsWith(prefix));
const firstMoveIs = (...sans: string[]) => (x: Played) => isOpeningCourse(x.course) && sans.includes(x.line.moves[0]?.san);

const STANDARD: { id: string; icon: string; title: string; what: string; match: (x: Played) => boolean }[] = [
  { id: 'el-clasico', icon: '⚔️', title: 'El Clásico', what: "any King's Pawn opening (1.e4)", match: firstMoveIs('e4') },
  { id: 'beyond-kings-pawn', icon: '🏰', title: "Beyond The King's Pawn", what: "any Queen's Pawn opening (1.d4)", match: firstMoveIs('d4') },
  { id: 'ello-mate', icon: '☕', title: "'Ello, Mate!", what: 'the English Opening (1.c4)', match: firstMoveIs('c4') },
  { id: 'hop-the-pony', icon: '🐴', title: 'Hop The Pony', what: 'the Réti and Van Geet openings combined (1.Nf3 and 1.Nc3)', match: firstMoveIs('Nf3', 'Nc3') },
  { id: 'viking', icon: '🛡️', title: 'Viking', what: 'the Scandinavian Defense', match: inFamily('Scandinavian Defense') },
  { id: 'mafioso', icon: '🎩', title: 'Mafioso', what: 'the Sicilian Defense', match: inFamily('Sicilian Defense') },
  { id: 'flying-dutchman', icon: '⛵', title: 'The Flying Dutchman', what: 'the Dutch Defense', match: inFamily('Dutch Defense') },
  { id: 'caro-kann', icon: '🙁', title: ':(', what: 'the Caro-Kann Defense', match: inFamily('Caro-Kann Defense') },
  { id: 'viennese-waltz', icon: '🎻', title: 'Viennese Waltz', what: 'the Vienna Game', match: inFamily('Vienna') },
  { id: 'royal-sacrifice', icon: '👸', title: 'The Royal Sacrifice', what: "the Queen's Gambit", match: inFamily("Queen's Gambit") },
  { id: 'no-show', icon: '📺', title: "They Didn't Make A Show About This One", what: "the King's Gambit", match: inFamily("King's Gambit") },
  { id: 'viva-italia', icon: '🍝', title: "Viva l'Italia", what: 'the Italian Game', match: inFamily('Italian Game') },
  { id: 'peter-horse', icon: '🐎', title: 'Peter, The Horse Is Here', what: 'any Four Knights Game', match: inFamily('Four Knights Game') },
  { id: 'nimzowitsch', icon: '🧐', title: "This One's Actually Pretty Good", what: 'the Nimzowitsch Defense', match: inFamily('Nimzowitsch Defense') },
  { id: 'divine-intervention', icon: '⛪', title: 'Divine Intervention', what: "the Bishop's Opening", match: inFamily("Bishop's Opening") },
  { id: 'conquistador', icon: '🗡️', title: 'Conquistador', what: 'the Ruy Lopez', match: inFamily('Ruy Lopez') },
  { id: 'braveheart', icon: '🏴', title: 'Braveheart', what: 'the Scotch Game', match: inFamily('Scotch Game') },
];

/** The longest run of practice days in a row. */
export function longestStreak(p: Progress): number {
  const days = practiceDays(p).sort();
  let best = 0;
  let run = 0;
  let prev = '';
  for (const d of days) {
    run = prev && addDays(prev, 1) === d ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  }
  return best;
}

export interface Extra {
  favorites: number;
  customCourses: Course[];
}

export function achievements(p: Progress, courses: Course[], extra: Extra): Achievement[] {
  const played = playedLines(p, courses);
  const perfects = played.reduce((n, x) => n + x.record.perfects, 0);
  const masteredLines = played.filter((x) => isMasteredLine(x.record)).length;
  const masteredCourses = courses.filter((c) => isMasteredCourse(p, c));
  const coursesTried = new Set(played.map((x) => x.course.id)).size;
  const count = (match: (x: Played) => boolean) => played.filter(match).length;
  const otherFirst = (c: Course) => isOpeningCourse(c) && !['e4', 'd4', 'c4', 'Nf3'].includes(c.lines[0]?.moves[0]?.san);
  const best = longestStreak(p);
  const biggestCustom = Math.max(0, ...extra.customCourses.map((c) => c.lines.filter((l) => l.moves.length > 0).length));

  const list: Achievement[] = [
    { id: 'first-steps', icon: '👣', title: 'First Steps', description: 'Play your first line to the end.', have: played.length, goal: 1 },
    { id: 'first-perfect', icon: '✨', title: 'Perfect!', description: 'Finish a line with no mistakes.', have: perfects, goal: 1 },
    { id: 'first-mastery', icon: '👑', title: 'Crowned', description: 'Master a line (10 Perfects on it).', have: masteredLines, goal: 1 },
    { id: 'royalty', icon: '🏆', title: 'Royalty', description: 'Master a whole course: every line it has.', have: masteredCourses.length, goal: 1 },
    { id: 'perfectionist', icon: '💜', title: 'Perfectionist', description: 'Collect 100 Perfects.', have: perfects, goal: 100 },
    { id: 'prepper', icon: '🎒', title: 'Prepper', description: 'Study at least 1 line in 50 different courses.', have: coursesTried, goal: 50 },
    ...STANDARD.map((s) => ({
      id: s.id, icon: s.icon, title: s.title,
      description: `Complete ${LINE_STANDARD} lines in ${s.what}, across all courses.`,
      have: count(s.match), goal: LINE_STANDARD,
    })),
    {
      id: 'always-ready', icon: '🎲', title: 'Always Ready',
      description: 'Master a course from the "Other first moves" group (not 1.e4, 1.d4, 1.c4 or 1.Nf3).',
      have: masteredCourses.filter(otherFirst).length, goal: 1,
    },
    {
      id: 'vibes', icon: '🌈', title: 'Vibes Based Chess',
      description: 'Master a course whose main line leaves you clearly worse (Grob, Englund Gambit, the Formation…).',
      have: masteredCourses.filter((c) => isOpeningCourse(c) && c.lines[0]?.verdict === 'bad-for-us').length, goal: 1,
    },
    {
      id: 'trapper', icon: '🪤', title: 'Trapper', description: 'Complete 10 "traps you can set" lines.',
      have: count((x) => x.line.kind === 'trap' && x.line.trapFor === 'us'), goal: 10,
    },
    {
      id: 'both-sides', icon: '☯️', title: 'Both Sides of the Board', description: 'Complete 10 lines as White and 10 as Black.',
      have: Math.min(10, count((x) => x.course.side === 'white')) + Math.min(10, count((x) => x.course.side === 'black')), goal: 20,
    },
    { id: 'marathon', icon: '🏃', title: 'Marathon', description: 'Complete 250 different lines.', have: played.length, goal: 250 },
    { id: 'on-fire', icon: '🔥', title: 'On Fire', description: 'Practice 7 days in a row.', have: best, goal: 7 },
    { id: 'unstoppable', icon: '☄️', title: 'Unstoppable', description: 'Practice 30 days in a row.', have: best, goal: 30 },
    { id: 'spring-cleaning', icon: '🧹', title: 'Spring Cleaning', description: 'Clean a dusty crown by practicing its course again.', have: p.dustOffs ?? 0, goal: 1 },
    { id: 'architect', icon: '📐', title: 'Course Architect', description: 'Make your own course with at least 5 lines in the Course Creator.', have: biggestCustom, goal: 5 },
    { id: 'collector', icon: '⭐', title: 'Collector', description: 'Add 10 openings to your favorites.', have: extra.favorites, goal: 10 },
  ];
  const dojo = dojoStats(p, courses);
  for (const belt of BELTS) {
    const parts = beltParts(belt, dojo);
    const sum = (k: 'have' | 'goal') => parts.reduce((n, x) => n + x[k], 0);
    list.push({ id: belt.id, icon: '🥋', title: belt.title, description: beltDescription(belt), have: sum('have'), goal: sum('goal'), parts, belt });
  }
  return list.map((a) => ({ ...a, have: p.earned?.[a.id] ? a.goal : Math.min(a.have, a.goal) }));
}

export const unlocked = (a: Achievement) => a.have >= a.goal;

/**
 * What the player has earned that isn't saved as earned yet, as a change to
 * make to the progress; null when there is nothing new.
 */
export function newlyEarned(p: Progress, courses: Course[], extra: Extra): ((p: Progress) => void) | null {
  const custom = new Set(extra.customCourses.map((c) => c.id));
  const mastered = courses.filter((c) => !custom.has(c.id) && !p.mastered?.includes(c.id) && hasMasteredEveryLine(p, c)).map((c) => c.id);
  const earned = achievements(p, courses, extra).filter((a) => unlocked(a) && !p.earned?.[a.id]).map((a) => a.id);
  if (!mastered.length && !earned.length) return null;
  return (next) => {
    next.mastered = [...(next.mastered ?? []), ...mastered];
    next.earned = { ...next.earned, ...Object.fromEntries(earned.map((id) => [id, today()])) };
  };
}

// ---------- statistics ----------

export interface Stat {
  label: string;
  value: string;
  note?: string;
}

const plural = (n: number, word: string, many = `${word}s`) => `${n.toLocaleString()} ${n === 1 ? word : many}`;

export function statistics(p: Progress, courses: Course[], extra: Extra): Stat[] {
  const played = playedLines(p, courses);
  const perfects = played.reduce((n, x) => n + x.record.perfects, 0);
  const plays = played.reduce((n, x) => n + x.record.done, 0);
  const masteredLines = played.filter((x) => isMasteredLine(x.record)).length;
  const masteredCourses = courses.filter((c) => isMasteredCourse(p, c)).length;
  const totalLines = courses.reduce((n, c) => n + masteryLines(c).length, 0);

  // Courses started: any line played or any position answered.
  const startedIds = new Set(played.map((x) => x.course.id));
  for (const k of Object.keys(p.cards)) startedIds.add(k.split('|')[0]);
  const started = courses.filter((c) => startedIds.has(c.id));
  const white = started.filter((c) => isOpeningCourse(c) && c.side === 'white').length;
  const later = started.filter((c) => !isOpeningCourse(c)).length;

  let right = 0;
  let wrong = 0;
  let learned = 0;
  for (const c of Object.values(p.cards)) {
    right += c.right;
    wrong += c.wrong;
    if (isLearned(c)) learned++;
  }
  const answers = right + wrong;

  const byCourse = new Map<string, number>();
  for (const x of played) byCourse.set(x.course.title, (byCourse.get(x.course.title) ?? 0) + x.record.done);
  const favorite = [...byCourse.entries()].sort((a, b) => b[1] - a[1])[0];

  const dojo = dojoStats(p, courses);
  const days = practiceDays(p).sort();
  const streak = streakOf(p);
  const dateText = (d: string) => new Date(d + 'T12:00').toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  const perfectRate = plays ? Math.round((100 * played.reduce((n, x) => n + Math.min(x.record.perfects, x.record.done), 0)) / plays) : 0;

  return [
    { label: 'Perfects', value: perfects.toLocaleString(), note: plays ? `${perfectRate}% of finished lines were Perfect` : undefined },
    { label: 'Lines mastered', value: masteredLines.toLocaleString(), note: `of ${totalLines.toLocaleString()} lines in all courses` },
    { label: 'Courses mastered', value: masteredCourses.toLocaleString(), note: `of ${courses.length} courses` },
    { label: 'Lines completed', value: played.length.toLocaleString(), note: `${plural(plays, 'play')} in total` },
    { label: 'Courses started', value: started.length.toLocaleString(), note: `${white} for White · ${started.length - white - later} for Black${later ? ` · ${plural(later, 'midgame or endgame', 'midgames and endgames')}` : ''}` },
    { label: 'Positions answered', value: answers.toLocaleString(), note: answers ? `${Math.round((100 * right) / answers)}% right` : undefined },
    { label: 'Positions learned', value: learned.toLocaleString() },
    { label: 'Current streak', value: plural(streak.count, 'day'), note: streak.count && !streak.today ? 'Practice today to keep it' : undefined },
    { label: 'Longest streak', value: plural(longestStreak(p), 'day') },
    { label: 'Days practiced', value: days.length.toLocaleString(), note: days.length ? `since ${dateText(days[0])}` : undefined },
    { label: 'Most played course', value: favorite ? favorite[0] : '–', note: favorite ? plural(favorite[1], 'line') + ' played' : undefined },
    { label: 'Dojo Perfects', value: dojo.perfects.toLocaleString(), note: dojo.bouts ? `${plural(dojo.bouts, 'bout')} · ${plural(dojo.openings, 'opening')}` : undefined },
    { label: 'Favorite openings', value: extra.favorites.toLocaleString() },
    { label: 'Courses you made', value: extra.customCourses.length.toLocaleString() },
  ];
}

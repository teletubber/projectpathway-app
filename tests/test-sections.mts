// Tests that midgame and endgame courses work, and stay out of everything
// that is about openings. Run: npm run test-sections
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';
import { achievements, statistics } from '../src/achievements/achievements.ts';
import { findDeparture } from '../src/analysis/openingKnowledge.ts';
import { courseInfo } from '../src/coach/courseInfo.ts';
import { movesText } from '../src/coach/prompt.ts';
import { LINKED_COURSES } from '../src/courses/linked.ts';
import { courseNote, inLibraryOrder, sectionOf, sectionTopics } from '../src/courses/sections.ts';
import type { Course } from '../src/courses/types.ts';
import { lineStart, moveLabel, resolveLine, START_FEN, validateCourse } from '../src/courses/validate.ts';
import { dojoStats } from '../src/dojo/belts.ts';
import { isCourseMove, masteredLines } from '../src/dojo/dojo.ts';
import { courseKeys, isMasteredCourse, masteryLines, PERFECTS_FOR_MASTERY, recordLine, type Progress } from '../src/practice/progress.ts';
import { buildSession } from '../src/practice/session.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const courses: Course[] = inLibraryOrder(
  readdirSync(join(root, 'courses'))
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(join(root, 'courses', f), 'utf8'))),
);
const later = courses.filter((c) => c.section);
const day = '2026-12-25';
const extra = { favorites: 0, customCourses: [] };
const master = (list: Course[]): Progress => {
  const p: Progress = { version: 1, cards: {}, courses: {} };
  for (const c of list) for (const l of masteryLines(c)) for (let i = 0; i < PERFECTS_FOR_MASTERY; i++) recordLine(p, c, l.id, true, day);
  return p;
};

let failed = 0;
const check = (name: string, ok: boolean) => {
  console.log(`${ok ? '✓' : '✗'} ${name}`);
  if (!ok) failed++;
};

// The courses themselves
{
  const midgames = sectionTopics(courses, 'midgame').flatMap((t) => t.courses);
  const endgames = sectionTopics(courses, 'endgame').flatMap((t) => t.courses);
  check('both sections have courses', midgames.length > 0 && endgames.length > 0 && midgames.length + endgames.length === later.length);
  check('every course is valid', later.every((c) => validateCourse(c, c.id).length === 0));
  check('no two courses of a section share a place', new Set(later.map((c) => `${c.section} ${c.order}`)).size === later.length);
  check('openings come first', courses.slice(0, -later.length).every((c) => sectionOf(c) === 'opening'));
  check('search finds a course by a lesson title', sectionTopics(courses, 'endgame', 'lucena').some((t) => t.courses.some((c) => c.id === 'end-rooks')));
  check('search stays inside the section', sectionTopics(courses, 'midgame', 'lucena').length === 0);
  check('lists say midgame or endgame, not a color', later.every((c) => courseNote(c) === c.section) && courseNote(courses[0]).startsWith('for '));
  const line = later[0].lines[0];
  const noStart = { ...later[0], lines: [{ ...line, start: undefined }] };
  check('a lesson without a start position is refused', validateCourse(noStart).some((e) => e.includes('"start"')));
  check('a broken start position is refused', validateCourse({ ...later[0], lines: [{ ...line, start: 'nonsense' }] }).some((e) => e.includes('bad "start"')));
}

// Lines start from their own position, and moves are numbered from there.
{
  check('moves follow from the start position', later.every((c) => c.lines.every((l) => {
    const moves = resolveLine(c, l);
    const board = new Chess(lineStart(l));
    return moves[0].fenBefore === lineStart(l) && moves.every((m) => (board.move(m.san), board.fen() === m.fenAfter));
  })));
  const black = '4k3/8/8/8/8/8/8/4K2R b K - 0 1';
  check('White moves first', moveLabel(0, 'e4') === '1. e4' && moveLabel(3, 'Nc6') === '2... Nc6');
  check('Black moves first', moveLabel(0, 'Kd7', black) === '1... Kd7' && moveLabel(1, 'O-O', black) === '2. O-O');
  const played = (start: string, moves: string[]): [string[], string[]] => {
    const board = new Chess(start);
    return [moves, [start, ...moves.map((m) => (board.move(m), board.fen()))]];
  };
  check('the coach reads both', movesText(...played(START_FEN, ['e4', 'e5', 'Nf3'])) === '1. e4 e5 2. Nf3' && movesText(...played(black, ['Kd7', 'O-O', 'Ke6'])) === '1... Kd7 2. O-O Ke6');
  const c = later.find((x) => x.side === 'black')!;
  const l = c.lines[0];
  check('coach notes use the same numbers', courseInfo(c, l, resolveLine(c, l), 1).notes![0].move === moveLabel(0, l.moves[0].san, l.start));
}

// Practice, mastery and achievements
{
  const empty: Progress = { version: 1, cards: {}, courses: {} };
  check('every course can be practiced', later.every((c) => courseKeys(c).length > 0 && buildSession([c], empty, day).length > 0));
  check('"all courses" starts with openings', buildSession(courses, empty, day).every((i) => !i.course.section));
  const p = master(later);
  check('every course can be mastered', later.every((c) => isMasteredCourse(p, c)));
  const list = achievements(p, courses, extra);
  const have = (id: string) => list.find((a) => a.id === id)!.have;
  check('they count for general achievements', have('royalty') === 1 && have('first-mastery') === 1);
  check('they do not count for opening achievements', ['el-clasico', 'beyond-kings-pawn', 'ello-mate', 'hop-the-pony', 'always-ready', 'vibes'].every((id) => have(id) === 0));
  check('statistics count them apart', statistics(p, courses, extra).find((s) => s.label === 'Courses started')!.note!.startsWith('0 for White · 0 for Black · '));
  check('The Dojo leaves them out', !masteredLines(p, courses, 'white').length && !masteredLines(p, courses, 'black').length && dojoStats(p, courses).openings === 0);
  check('The Dojo does not accept their moves', later.every((c) => {
    const m = resolveLine(c, c.lines[0])[0];
    return !isCourseMove([c], c.side, m.fenBefore, 0, m.from, m.to);
  }));
}

// A game that passes through a midgame position is still judged by the openings.
{
  const c = later[0];
  const moves = resolveLine(c, c.lines[0]);
  const history = [moves[0].fenBefore, ...moves.map((m) => m.fenAfter)];
  check('game review names opening courses only', findDeparture(history, moves.map((m) => m.san), c.side, [c], () => true) === null);
}

// Openings with several Lichess names show the same courses under each name.
{
  const byId = new Map(courses.map((c) => [c.id, c]));
  const missing = Object.values(LINKED_COURSES).flat().filter((id) => !byId.has(id) || byId.get(id)!.section);
  check('every linked course exists', missing.length === 0);
  const names = new Set(
    readdirSync(join(root, 'data', 'lichess-openings'))
      .filter((f) => f.endsWith('.tsv'))
      .flatMap((f) => readFileSync(join(root, 'data', 'lichess-openings', f), 'utf8').split('\n').map((r) => r.split('\t')[1] ?? '')),
  );
  // "Vienna Gambit" is only a heading for "Vienna Gambit, with ...".
  const known = (n: string) => [...names].some((x) => x === n || x.startsWith(`${n}:`) || x.startsWith(`${n},`));
  check('every linked name is a Lichess opening', Object.keys(LINKED_COURSES).every(known));
  const oneSided = Object.entries(LINKED_COURSES).filter(([name, ids]) => {
    const list = [...courses.filter((c) => c.opening === name), ...ids.map((id) => byId.get(id)!)];
    return new Set(list.map((c) => c.side)).size < 2;
  });
  check('every linked opening has a course for both sides', oneSided.length === 0);
}

console.log(failed ? `\n${failed} check(s) failed` : '\nAll section checks passed');
process.exit(failed ? 1 : 0);

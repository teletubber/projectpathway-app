// Tests the practice schedule and the choice of lines. Run: npm run test-practice
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Course } from '../src/courses/types.ts';
import { addDays, countKeys, courseKeys, courseStats, grade, lineKeys, type Progress } from '../src/practice/progress.ts';
import { buildSession, hasWork, NEW_LINES_PER_SESSION } from '../src/practice/session.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const course: Course = { id: 'italian-game', ...JSON.parse(readFileSync(join(root, 'courses', 'italian-game.json'), 'utf8')) };
const day = '2026-12-19';
const fresh = (): Progress => ({ version: 1, cards: {}, courses: {} });

let failed = 0;
const check = (name: string, ok: boolean) => {
  console.log(`${ok ? '✓' : '✗'} ${name}`);
  if (!ok) failed++;
};

// Schedule
{
  const p = fresh();
  const k = 'x|pos|e4';
  grade(p, 'x', k, 'right', day);
  check('first right answer: back tomorrow', p.cards[k].box === 1 && p.cards[k].due === addDays(day, 1));
  grade(p, 'x', k, 'right', addDays(day, 1));
  check('second right answer: back in 3 days', p.cards[k].due === addDays(day, 4));
  grade(p, 'x', k, 'wrong', addDays(day, 4));
  check('wrong answer: box 1 and due again today', p.cards[k].box === 1 && p.cards[k].due === addDays(day, 4) && p.cards[k].lapsed);
  grade(p, 'x', k, 'right', addDays(day, 4));
  check('right after a miss the same day: back tomorrow, not promoted', p.cards[k].box === 1 && p.cards[k].due === addDays(day, 5));
  grade(p, 'x', k, 'hint', addDays(day, 5));
  check('hint used: stays in its box, back tomorrow', p.cards[k].box === 1 && p.cards[k].due === addDays(day, 6));
  for (let i = 0; i < 10; i++) grade(p, 'x', k, 'right', day);
  check('box never goes past 60 days', p.cards[k].box === 6 && p.cards[k].due === addDays(day, 60));
  check('course is marked as studied', p.courses.x.lastStudied === day);
}

// Cards and lines
{
  const keys = courseKeys(course);
  const watch = course.lines.find((l) => l.trapFor === 'them')!;
  check('shared positions (1.e4 etc.) are one card', keys.length < course.lines.flatMap((l) => lineKeys(course, l)).length);
  const watchOnly = lineKeys(course, watch).filter((k) => !course.lines.some((l) => l !== watch && lineKeys(course, l).includes(k)));
  check('traps to avoid are not practised', watchOnly.length > 0 && !watchOnly.some((k) => keys.includes(k)));

  const p = fresh();
  const first = buildSession([course], p, day);
  check(`new learner gets at most ${NEW_LINES_PER_SESSION} new lines, main line first`, first.length <= NEW_LINES_PER_SESSION && first[0].line.kind === 'main');

  // Learn every line perfectly today.
  for (const l of course.lines) for (const k of lineKeys(course, l)) if (!p.cards[k]) grade(p, course.id, k, 'right', day);
  check('nothing due right after learning', buildSession([course], p, day).length === 0);
  const s = courseStats(p, course, day);
  check('all lines count as learned', s.linesLearned === s.lines && s.accuracy === 1);

  const tomorrow = addDays(day, 1);
  const c = countKeys(p, keys, tomorrow);
  check('everything is due tomorrow', c.due === keys.length);
  const review = buildSession([course], p, tomorrow);
  check('review covers each due position once, not every line', review.length <= course.lines.length - 1 && review.length > 0);
  // After answering the main line tomorrow, lines with nothing else due are skipped.
  for (const k of lineKeys(course, review[0].line)) grade(p, course.id, k, 'right', tomorrow);
  const onlyShared = course.lines.filter((l) => lineKeys(course, l).every((k) => lineKeys(course, review[0].line).includes(k)));
  check('a line with nothing left to ask is skipped', onlyShared.every((l) => !hasWork({ course, line: l }, p, tomorrow)));
}

console.log(failed ? `\n${failed} check(s) failed` : '\nAll practice checks passed');
process.exit(failed ? 1 : 0);

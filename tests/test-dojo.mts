// Tests The Dojo: which lines the bot plays, what counts, and the belts. Run: npm run test-dojo
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { achievements, newlyEarned, unlocked } from '../src/achievements/achievements.ts';
import { START_FEN } from '../src/board/gameTree.ts';
import type { Course } from '../src/courses/types.ts';
import type { ResolvedMove } from '../src/courses/validate.ts';
import { BELTS, currentBelt, dojoStats } from '../src/dojo/belts.ts';
import { botMove, finishedLines, isCourseMove, linesThrough, masteredLines, movesHere, recordBout, type DojoLine, type Side } from '../src/dojo/dojo.ts';
import { applyRenames } from '../src/practice/renames.ts';
import { crownOf, lineKey, masteryLines, PERFECTS_FOR_MASTERY, recordLine, streakOf, type Progress } from '../src/practice/progress.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const courses: Course[] = readdirSync(join(root, 'courses'))
  .filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(readFileSync(join(root, 'courses', f), 'utf8')));
const get = (id: string) => courses.find((c) => c.id === id)!;
const day = '2026-12-24';
const fresh = (): Progress => ({ version: 1, cards: {}, courses: {} });
const master = (p: Progress, c: Course, lineId: string, times = PERFECTS_FOR_MASTERY) => {
  for (let i = 0; i < times; i++) recordLine(p, c, lineId, true, day);
};

let failed = 0;
const check = (name: string, ok: boolean) => {
  console.log(`${ok ? '✓' : '✗'} ${name}`);
  if (!ok) failed++;
};

/** Plays a bout with a player who always knows a right move. */
function play(p: Progress, pool: DojoLine[], side: Side) {
  const played: ResolvedMove[] = [];
  for (;;) {
    const fen = played.length ? played[played.length - 1].fenAfter : START_FEN;
    const lines = linesThrough(pool, fen, played.length);
    if (!lines.length) return { played, finished: finishedLines(pool, played) };
    const ours = (fen.split(' ')[1] === 'w') === (side === 'white');
    const options = movesHere(lines, played.length);
    played.push(ours ? options[Math.floor(Math.random() * options.length)] : botMove(lines, played.length, p));
  }
}

// Which lines come up
{
  const p = fresh();
  const italian = get('italian-game');
  check('nothing mastered: no lines', masteredLines(p, courses, 'white').length === 0);
  master(p, italian, italian.lines[0].id, PERFECTS_FOR_MASTERY - 1);
  check('9 Perfects is not mastered', masteredLines(p, courses, 'white').length === 0);
  master(p, italian, italian.lines[0].id, 1);
  check('10 Perfects is', masteredLines(p, courses, 'white').length === 1);
  check('only for the side the course teaches', masteredLines(p, courses, 'black').length === 0);
  check('another course move is recognized', isCourseMove(courses, 'white', START_FEN, 0, 'd2', 'd4'));
  check('a move no course plays is not', !isCourseMove(courses, 'white', italian ? masteredLines(p, courses, 'white')[0].moves[2].fenBefore : '', 2, 'h2', 'h4'));
}

// With every line of every course mastered, bouts always end in a real mastered line.
for (const side of ['white', 'black'] as const) {
  const p = fresh();
  for (const c of courses) for (const l of masteryLines(c)) (p.lines ??= {})[lineKey(c.id, l.id)] = { done: 10, perfects: 10, first: day, last: day };
  const pool = masteredLines(p, courses, side);
  let ok = true;
  const seen = new Set<string>();
  for (let i = 0; i < 150; i++) {
    const { finished } = play(p, pool, side);
    if (!finished.length) ok = false;
    finished.forEach((l) => seen.add(l.course.id));
    recordBout(p, finished, true, day);
  }
  check(`${side}: 150 bouts all end in a mastered line (${pool.length} lines)`, ok);
  check(`${side}: many different courses come up (${seen.size})`, seen.size >= 25);
}

// Saving a bout
{
  const p = fresh();
  const c = get('danish-gambit');
  master(p, c, c.lines[0].id);
  const pool = masteredLines(p, courses, 'white');
  const next = '2026-12-25';
  recordBout(p, play(p, pool, 'white').finished, false, next);
  check('a bout with a miss counts as a bout, not a Perfect', p.dojo!.bouts === 1 && p.dojo!.perfects === 0);
  check('it counts for the streak', streakOf(p, next).count === 2);
  recordBout(p, play(p, pool, 'white').finished, true, next);
  check('a Perfect bout counts', p.dojo!.perfects === 1 && dojoStats(p, courses).openings === 1);
  const key = lineKey(c.id, c.lines[0].id);
  applyRenames(p, { [key]: `${c.id}|new` });
  check('a renamed line keeps its Dojo Perfects', p.dojo!.lines[`${c.id}|new`].perfects === 1 && !p.dojo!.lines[key]);
  check('crowns are not affected', crownOf(p, c) === 'none');
}

// Belts
{
  const extra = { favorites: 0, customCourses: [] };
  const byOpening = [...new Map(courses.map((c) => [c.opening, c])).values()];
  const at = (perfects: number, openings: number): Progress => {
    const p = fresh();
    p.dojo = { bouts: perfects, perfects, lines: {} };
    for (const c of byOpening.slice(0, openings)) p.dojo.lines[lineKey(c.id, masteryLines(c)[0].id)] = { done: 1, perfects: 1 };
    return p;
  };
  check('no Perfects: no belt', currentBelt(at(0, 0), courses) === undefined);
  check('1000 Perfects on one line is still a White Belt', currentBelt(at(1000, 1), courses)?.id === 'belt-white');
  check('each belt is reached exactly at its numbers', BELTS.every((b) => currentBelt(at(b.perfects, b.openings), courses) === b));
  check('one Perfect short, or one opening short, is not enough', BELTS.slice(1).every((b) =>
    currentBelt(at(b.perfects - 1, b.openings), courses) !== b && currentBelt(at(b.perfects, b.openings - 1), courses) !== b));
  const p = at(150, 15);
  const got = achievements(p, courses, extra).filter((a) => a.belt && unlocked(a)).map((a) => a.belt!.id);
  check('Black Belt unlocks every belt up to it, not Ninja', got.length === 8 && !got.includes('belt-ninja'));
  newlyEarned(p, courses, extra)!(p);
  p.dojo = undefined;
  check('an earned belt is kept', currentBelt(p, courses)?.id === 'belt-black');
}

console.log(failed ? `\n${failed} check(s) failed` : '\nAll Dojo checks passed');
process.exit(failed ? 1 : 0);

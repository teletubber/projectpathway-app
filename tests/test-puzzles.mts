// Tests the Puzzles tab: the collection, choosing puzzles, the rating, and
// puzzles made from the player's own mistakes. Run: npm run test-puzzles
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PosEval } from '../src/analysis/evals.ts';
import { fromPgn, type Side } from '../src/analysis/games.ts';
import { buildReview } from '../src/analysis/review.ts';
import { parsePuzzles, pickPuzzle, toSolver, type Puzzle } from '../src/puzzles/collection.ts';
import { gradeMistake, isDueMistake, isLearnedMistake, mergeMistakes, mistakesIn, nudgeFor } from '../src/puzzles/mistakes.ts';
import { newRating, readPuzzleProgress, START_RATING } from '../src/puzzles/puzzleStore.ts';
import { isMate, play } from '../src/puzzles/solver.ts';
import { THEMES } from '../src/puzzles/themes.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { createSaves } = createRequire(import.meta.url)('../electron/saves.cjs');

let failed = 0;
const check = (name: string, ok: boolean) => {
  console.log(`${ok ? '✓' : '✗'} ${name}`);
  if (!ok) failed++;
};

// ---------- The collection ----------
const all = parsePuzzles(readFileSync(join(root, 'src/puzzles/puzzles.txt'), 'utf8'));
{
  check(`thousands of puzzles (${all.length})`, all.length >= 5000);
  check('every puzzle has its own id', new Set(all.map((p) => p.id)).size === all.length);
  const bad: string[] = [];
  for (const p of all) {
    const s = toSolver(p);
    let fen = p.fen;
    let ok = p.moves.length % 2 === 0 && Number.isFinite(p.rating) && p.themes.length > 0;
    for (const [i, uci] of p.moves.entries()) {
      const m = play(fen, uci);
      // The player makes the 2nd, 4th... move, and only ever promotes to a queen.
      if (!m || (i % 2 === 1 && ((fen.split(' ')[1] === 'w') !== (s.side === 'white') || (uci[4] ?? 'q') !== 'q'))) {
        ok = false;
        break;
      }
      fen = m.fenAfter;
    }
    if (ok && p.themes.some((t) => t.startsWith('mateIn')) && !isMate(fen)) ok = false;
    if (!ok) bad.push(p.id);
  }
  if (bad.length) console.log(`  ${bad.slice(0, 10).join(', ')}`);
  check('every solution is legal, and every mate is a mate', bad.length === 0);
  const few = THEMES.filter((t) => all.filter((p) => p.themes.includes(t.id) && p.rating >= 700 && p.rating <= 1300).length < 25);
  if (few.length) console.log(`  Few: ${few.map((t) => t.id).join(', ')}`);
  check('every theme has puzzles around the player\'s level', few.length === 0);
}

// ---------- Choosing ----------
{
  const make = (id: string, rating: number, themes = ['fork']): Puzzle => ({ id, fen: '', moves: [], rating, themes });
  const list = Array.from({ length: 200 }, (_, i) => make(`p${i}`, 500 + i * 10, i % 2 ? ['fork'] : ['pin']));
  const picks = Array.from({ length: 100 }, () => pickPuzzle(list, { rating: 900, seen: {} })!);
  check('puzzles are close to the wanted rating', picks.every((p) => Math.abs(p.rating - 900) <= 150) && new Set(picks.map((p) => p.id)).size > 5);
  check('only the chosen theme', Array.from({ length: 50 }, () => pickPuzzle(list, { rating: 900, theme: 'pin', seen: {} })!).every((p) => p.themes[0] === 'pin'));
  const seen = Object.fromEntries(list.slice(1).map((p) => [p.id, 1 as const]));
  check('new puzzles come first', pickPuzzle(list, { rating: 2400, seen })!.id === 'p0');
  check('when all are done, they come again, but never the same one twice in a row', pickPuzzle(list.slice(0, 2), { rating: 500, seen: { p0: 1, p1: 0 }, last: 'p0' })!.id === 'p1');
  check('no puzzles, no crash', pickPuzzle([], { rating: 900, seen: {} }) === undefined);
}

// ---------- The rating ----------
{
  check('solving raises it, missing lowers it', newRating(900, 0, 900, true) === 940 && newRating(900, 0, 900, false) === 860);
  check('it settles down', newRating(900, 100, 900, true) === 910);
  check('a much easier puzzle hardly counts', newRating(1500, 100, 800, true) - 1500 <= 1);
  check('it never drops below 400', newRating(400, 0, 400, false) === 400);
}

// ---------- The player's own mistakes ----------
{
  const fixtures = JSON.parse(readFileSync(join(root, 'tests/fixtures/reviewed-games.json'), 'utf8')) as { pgn: string; me: Side; evals: (Omit<PosEval, 'pv'> & { pv: string })[] }[];
  const reviews = fixtures.map((f) => buildReview(fromPgn(f.pgn, f.me)!, f.evals.map((e) => ({ ...e, pv: e.pv.split(' ').filter(Boolean) }))));
  const day = '2026-12-25';
  const found = reviews.flatMap((r) => mistakesIn(r, day));
  check(`mistakes are found in reviewed games (${found.length})`, found.length > 0);
  check('only the player\'s own moves', reviews.every((r) => mistakesIn(r).every((m) => r.moves[m.ply].mine && (m.fen.split(' ')[1] === 'w') === (r.game.me === 'white'))));
  check('each has a legal better move, different from the one played', found.every((m) => play(m.fen, m.best) && m.best.slice(0, 4) !== m.played.uci));
  check('each has a hint and an explanation', found.every((m) => nudgeFor(m) && m.better && m.problem));
  check('the same position is only added once', mergeMistakes(found, found.map((m) => ({ ...m, id: `again-${m.id}` }))).length === mergeMistakes([], found).length);

  let m = found[0];
  check('a new one is asked at once', isDueMistake(m, day));
  m = gradeMistake(m, 'wrong', day);
  check('a missed one is asked again the same day', isDueMistake(m, day) && m.wrong === 1);
  m = gradeMistake(m, 'right', day);
  check('found: it comes back the next day', !isDueMistake(m, day) && isDueMistake(m, '2026-12-26'));
  m = gradeMistake(gradeMistake(m, 'right', '2026-12-26'), 'right', '2026-12-29');
  check('found three times in a row: learned, and it still comes back later', isLearnedMistake(m) && isDueMistake(m, '2027-01-05'));
  check('missed again: no longer learned', !isLearnedMistake(gradeMistake(m, 'wrong', day)));
  check('a hint brings it back the next day', gradeMistake(m, 'hint', day).due === '2026-12-26' && !isLearnedMistake(gradeMistake(m, 'hint', day)));
}

// ---------- Saving ----------
{
  const folder = mkdtempSync(join(tmpdir(), 'pathway-'));
  const saves = createSaves(folder, '1.0.0');
  check('nothing saved at first', saves.load('puzzles') === null);
  saves.save('puzzles', '{"rating":950}');
  saves.save('puzzles', '{"rating":960}');
  check('puzzle progress is saved and backed up', saves.load('puzzles') === '{"rating":960}' && readdirSync(join(folder, 'backups')).some((f) => f.startsWith('puzzles.')));
  const read = readPuzzleProgress({ rating: 'x', mistakes: [null, { id: 1 }], done: [] })!;
  check('damaged parts are replaced, not fatal', read.rating === START_RATING && read.mistakes.length === 0 && !Array.isArray(read.done));
  check('nonsense is refused', readPuzzleProgress('x') === null);
}

console.log(failed ? `\n${failed} check(s) failed` : '\nAll puzzle checks passed');
process.exit(failed ? 1 : 0);

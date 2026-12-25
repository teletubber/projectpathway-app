// Tests My Repertoire: which lines are studied and in what order, what isn't
// covered, and suggestions from games. Run: npx tsx tests/test-repertoire.mts
// (Not in package.json: a change to its scripts makes GitHub re-check every course.)
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Game } from '../src/analysis/games.ts';
import type { Course } from '../src/courses/types.ts';
import { playLine, resolveLine } from '../src/courses/validate.ts';
import { cardKey, grade, lineKeys, PERFECTS_FOR_MASTERY, practicable, recordLine, type Progress } from '../src/practice/progress.ts';
import { sessionFrom } from '../src/practice/session.ts';
import { parseOdds } from '../src/repertoire/odds.ts';
import { checkRepertoire, choicesOf, gapsOf, planItems, planStats, rankLines, slotOf, START_SIZE, studyLines, type Pick } from '../src/repertoire/plan.ts';
import { STARTERS, suggestFromGames } from '../src/repertoire/suggest.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const courses: Course[] = readdirSync(join(root, 'courses'))
  .filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(readFileSync(join(root, 'courses', f), 'utf8')));
const odds = parseOdds(readFileSync(join(root, 'src', 'repertoire', 'odds.txt'), 'utf8'));
const get = (id: string) => courses.find((c) => c.id === id)!;
const pick = (courseId: string, choices: Pick['choices'] = {}): Pick => ({ courseId, size: START_SIZE, choices });
const day = '2026-12-25';
const empty = (): Progress => ({ version: 1, cards: {}, courses: {} });
const key = (fen: string) => fen.split(' ').slice(0, 4).join(' ');
const fits = courses.filter((c) => slotOf(c));

let failed = 0;
const check = (name: string, ok: boolean) => {
  console.log(`${ok ? '✓' : '✗'} ${name}`);
  if (!ok) failed++;
};

/** Whether our side ever plays two different moves in one position. */
const consistent = (lines: { course: Course; line: Course['lines'][number] }[]) => {
  const moves = new Map<string, string>();
  return lines.every(({ course, line }) =>
    resolveLine(course, line).every((m) => {
      if (!m.ours) return true;
      const known = moves.get(key(m.fenBefore));
      moves.set(key(m.fenBefore), m.san);
      return !known || known === m.san;
    }),
  );
};

// Study plans
{
  check('the odds cover the first moves', (odds.get(key(playLine(get('italian-game').lines[0])[0].fenBefore))?.total ?? 0) > 10000);
  check('every opening gets a plan', fits.every((c) => studyLines(c, pick(c.id), odds).length > 0));
  check('a plan never has two moves of ours in one position', fits.every((c) => consistent(rankLines(c, pick(c.id), odds))));
  check('no line twice, and no traps that are only watched', fits.every((c) => {
    const lines = rankLines(c, pick(c.id), odds).map((l) => l.line);
    return new Set(lines).size === lines.length && lines.every(practicable);
  }));
  check('chances are shares, most common first', fits.every((c) => {
    const list = rankLines(c, pick(c.id), odds).slice(1).map((l) => l.chance ?? 0);
    return list.every((x, i) => x >= 0 && x <= 1 && (i === 0 || x <= list[i - 1] + 1e-9));
  }));
  const italian = studyLines(get('italian-game'), pick('italian-game'), odds);
  check('it starts with the main line', italian[0].line.id === 'main' && italian.length === START_SIZE);
  check('the Two Knights come early', italian.slice(1, 3).some((l) => l.line.moves[5].san === 'Nf6'));
}

// The player's own choices
{
  const c = get('italian-game');
  const list = choicesOf(c, pick(c.id), odds);
  const evans = list.find((x) => x.options.some((o) => o.san === 'b4'))!;
  check('the Evans Gambit can be chosen', !!evans && evans.chosen === 'c3');
  const plan = rankLines(c, pick(c.id, { [evans.at]: 'b4' }), odds);
  const at = (l: (typeof plan)[number]) => playLine(l.line).find((m) => key(m.fenBefore) === evans.at)?.san;
  check('the plan follows the choice', plan.some((l) => at(l) === 'b4') && plan.every((l) => [undefined, 'b4'].includes(at(l))));
  check('a choice the course no longer has is ignored', rankLines(c, pick(c.id, { [evans.at]: 'Qh5' }), odds)[0].line.id === 'main');
  check('every choice of every opening gives a consistent plan', fits.every((x) =>
    choicesOf(x, pick(x.id), odds).every((ch) => ch.options.every((o) => {
      const lines = rankLines(x, pick(x.id, { [ch.at]: o.san }), odds);
      return lines.length > 0 && consistent(lines);
    }))));
}

// Slots and gaps
{
  check('slots', slotOf(get('italian-game')) === 'white' && slotOf(get('caro-kann')) === 'e4' && slotOf(get('slav-defense')) === 'd4');
  check('midgames and 1.c4 courses for Black have none', slotOf(get('mid-rooks')) === null && slotOf(get('symmetrical-black')) === null);
  check('every starter exists in its slot', Object.entries(STARTERS).every(([slot, list]) => list.every((s) => slotOf(get(s.courseId)) === slot)));
  const gaps = (ids: string[]) => gapsOf(ids.map((id) => ({ course: get(id), pick: pick(id) })), courses, odds, ['italian-game']);
  const italian = gaps(['italian-game']).map((g) => g.course.id);
  check('the Italian leaves the Sicilian open', italian.includes('sicilian-defense-white'));
  check('adding it closes the gap', !gaps(['italian-game', 'sicilian-defense-white']).some((g) => g.course.id === 'sicilian-defense-white'));
  check('the preferred course answers 1...e5', gaps(['sicilian-defense-white']).some((g) => g.course.id === 'italian-game'));
  check('Black is not asked about other first moves', gaps(['queens-gambit-declined']).every((g) => g.moves[0] === 'd4' && g.course.side === 'black'));
  check('nothing chosen, nothing missing', gaps([]).length === 0);
}

// Progress and practice
{
  const c = get('italian-game');
  const plan = studyLines(c, pick(c.id), odds);
  const p = empty();
  check('the main line is next', planStats(p, plan).next === plan[0] && planStats(p, plan).share === 0);
  for (const m of resolveLine(c, plan[0].line)) if (m.ours) grade(p, c.id, cardKey(c, m), 'right', day);
  check('a practiced line counts as learned', planStats(p, plan).learned === 1 && planStats(p, plan).next === plan[1]);
  for (let i = 0; i < PERFECTS_FOR_MASTERY; i++) recordLine(p, c, plan[1].line.id, true, day);
  const s = planStats(p, plan);
  check('earlier Perfects count', s.mastered === 1 && s.learned === 2 && s.share === 1 / plan.length);
  const caro = studyLines(get('caro-kann'), pick('caro-kann'), odds);
  const items = planItems([plan, caro]);
  check('openings take turns', items[0].course === c && items[1].course.id === 'caro-kann' && items[2].course === c && items.length === plan.length + caro.length);
  const wanted = new Set(items.map((i) => i.line));
  const session = sessionFrom(items, empty(), day);
  check('practice asks only the repertoire', session.length > 0 && session.every((i) => wanted.has(i.line)));
  const known = new Set(items.flatMap((i) => lineKeys(i.course, i.line)));
  check('and only its positions', session.flatMap((i) => lineKeys(i.course, i.line)).every((k) => known.has(k)));
}

// Suggestions from games
{
  const stems = (c: Course) => {
    const at: Record<string, number> = { 'italian-game': 5, 'caro-kann': 2 };
    return at[c.id] ? [{ fen: playLine(c.lines[0])[at[c.id] - 1].fenAfter, plies: at[c.id] }] : [];
  };
  const game = (me: 'white' | 'black', moves: string, won: boolean): Game => ({
    id: String(Math.random()), site: 'pasted', white: { name: 'a' }, black: { name: 'b' }, me, winner: won ? me : 'draw', ending: '', moves: moves.split(' '),
  });
  const games = [
    ...[true, true, false].map((w) => game('white', 'e4 e5 Nf3 Nc6 Bc4 Nf6', w)),
    ...[true, false].map((w) => game('black', 'e4 c6 d4 d5', w)),
    game('black', 'c4 e5', true),
  ];
  const found = suggestFromGames(games, courses, stems);
  check('an opening played three times is suggested', found.white.length === 1 && found.white[0].course.id === 'italian-game' && found.white[0].games === 3 && found.white[0].won === 2);
  check('two games are not enough', found.e4.length === 0 && found.d4.length === 0);
}

// The saved file
{
  check('a broken file is refused', checkRepertoire(null) === null && checkRepertoire({ picks: 3 }) === null);
  const r = checkRepertoire({ picks: [{ courseId: 'caro-kann' }, null, { size: 4 }], only: 'yes' })!;
  check('missing parts get defaults', r.picks.length === 1 && r.picks[0].size === START_SIZE && r.only === false);
}

console.log(failed ? `\n${failed} check(s) failed` : '\nAll repertoire checks passed');
process.exit(failed ? 1 : 0);

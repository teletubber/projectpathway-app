// Tests reading games from Lichess and Chess.com (with a stand-in server) and
// the feedback of the game review. Run: npm run test-analysis
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { finished, whiteChances, type PosEval } from '../src/analysis/evals.ts';
import { fromChesscom, fromLichess, fromPgn, outcome, type Side } from '../src/analysis/games.ts';
import { findDeparture } from '../src/analysis/openingKnowledge.ts';
import { buildReview, commonMistake, type Review } from '../src/analysis/review.ts';
import { lineFromSan } from '../src/board/gameTree.ts';
import type { Course } from '../src/courses/types.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { createGames } = require('../electron/games.cjs');
const { createSaves } = require('../electron/saves.cjs');

let failed = 0;
const check = (name: string, ok: boolean) => {
  console.log(`${ok ? '✓' : '✗'} ${name}`);
  if (!ok) failed++;
};

// ---------- Reading games ----------
const lichessGame = (id: string, createdAt: number, extra = {}) => ({
  id, rated: true, variant: 'standard', speed: 'blitz', createdAt, status: 'resign', winner: 'black',
  players: { white: { user: { name: 'Rival', id: 'rival' }, rating: 812 }, black: { user: { name: 'Tester', id: 'tester' }, rating: 790 } },
  moves: 'e4 e5 Nf3 Nc6', clocks: [30003, 30003, 29800, 29500], clock: { initial: 300, increment: 3, totalTime: 420 }, ...extra,
});
const chesscomPgn = `[Event "Live Chess"]\n[Site "Chess.com"]\n[Result "1-0"]\n[ECO "C20"]\n\n1. e4 {[%clk 0:09:58.5]} 1... e5 {[%clk 0:09:57]} 2. Qh5 {[%clk 0:09:50]} 2... Ke7 {[%clk 0:09:40]} 3. Qxe5# {[%clk 0:09:45]} 1-0\n`;
const chesscomGame = (id: string, end_time: number, extra = {}) => ({
  url: `https://www.chess.com/game/live/${id}`, uuid: id, pgn: chesscomPgn, time_control: '600', end_time, rated: true, time_class: 'rapid', rules: 'chess',
  white: { username: 'Tester', rating: 805, result: 'win' }, black: { username: 'rival', rating: 799, result: 'checkmated' }, ...extra,
});
{
  const l = fromLichess(lichessGame('abc', 1), 'tester')!;
  check('Lichess: sides, result and clock', l.me === 'black' && outcome(l) === 'won' && l.clock === '5+3' && l.clocks?.[3] === 295 && l.ending === 'by resignation');
  // Real games that end between moves have one more clock time than moves.
  check('Lichess: an extra clock time at the end', fromLichess(lichessGame('y', 1, { clocks: [30003, 30003, 29800, 29500, 29100] }), 'tester')?.clocks?.length === 4);
  check('Lichess: other variants are left out', fromLichess(lichessGame('x', 1, { variant: 'atomic' }), 'tester') === null);
  const c = fromChesscom(chesscomGame('1', 1000), 'tester')!;
  check('Chess.com: moves, clocks and result', c.moves.join(' ') === 'e4 e5 Qh5 Ke7 Qxe5#' && c.clocks?.[0] === 598.5 && c.me === 'white' && outcome(c) === 'won' && c.ending === 'by checkmate');
  check('Chess.com: daily games', fromChesscom(chesscomGame('2', 1, { time_control: '1/259200' }), 'tester')?.clock === '3 days');
  check('a pasted list of moves', fromPgn('1. e4 e5 2. Nf3', 'white')?.moves.length === 3);
  check('pasted nonsense is refused', fromPgn('hello there', 'white') === null);
}

// ---------- Talking to the sites ----------
{
  const asked: string[] = [];
  let agent = '';
  let limited = false;
  const month = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) / 1000;
  const server = createServer((req, res) => {
    const url = new URL(req.url!, 'http://x');
    asked.push(url.pathname);
    agent = String(req.headers['user-agent']);
    const json = (v: unknown) => res.end(JSON.stringify(v));
    if (limited) return void res.writeHead(429).end('');
    if (url.pathname === '/api/user/tester') return json({ id: 'tester', username: 'Tester' });
    if (url.pathname === '/api/user/closed') return json({ id: 'closed', username: 'closed', disabled: true });
    if (url.pathname === '/api/games/user/Tester') {
      const until = Number(url.searchParams.get('until') ?? Infinity);
      const all = [300, 200, 100].filter((t) => t <= until).slice(0, Number(url.searchParams.get('max')));
      return void res.end(all.map((t) => `${JSON.stringify(lichessGame(`g${t}`, t))}\n`).join(''));
    }
    if (url.pathname === '/pub/player/tester') return json({ username: 'tester', url: 'https://www.chess.com/member/Tester', status: 'basic' });
    if (url.pathname === '/pub/player/tester/games/archives') return json({ archives: ['2026/10', '2026/11', '2026/12'].map((m) => `https://api.chess.com/pub/player/tester/games/${m}`) });
    const m = /games\/2026\/(\d+)$/.exec(url.pathname);
    if (m) return json({ games: [1, 2].map((d) => chesscomGame(`${m[1]}-${d}`, month(2026, Number(m[1]), d))) });
    res.writeHead(404).end('{}');
  });
  await new Promise<void>((r) => server.listen(0, r));
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  const games = createGames({ fetch, lichess: base, chesscom: base });
  const code = (p: Promise<unknown>) => p.then(() => 'ok', (e: { code: string }) => e.code);

  check('Lichess: the name is spelled as on the site', (await games.player('lichess', ' tester ')).username === 'Tester');
  check('Chess.com: the name is spelled as on the site', (await games.player('chesscom', 'TESTER')).username === 'Tester');
  check('an unknown player is reported', (await code(games.player('lichess', 'nobody'))) === 'no-player');
  check('a closed account is reported', (await code(games.player('lichess', 'closed'))) === 'no-player');
  asked.length = 0;
  check('a web address is not a name', (await code(games.player('lichess', '../../x'))) === 'bad-name' && asked.length === 0);
  const first = await games.games('lichess', 'Tester', { max: 2 });
  const second = await games.games('lichess', 'Tester', { max: 2, before: 200 });
  check('Lichess: newest first, then older ones', first.games.map((g: { id: string }) => g.id).join() === 'g300,g200' && first.more && second.games.map((g: { id: string }) => g.id).join() === 'g100' && !second.more);
  asked.length = 0;
  const c1 = await games.games('chesscom', 'Tester', { max: 3 });
  check('Chess.com: opens only the months it needs', c1.games.map((g: { uuid: string }) => g.uuid).join() === '12-2,12-1,11-2' && c1.more && asked.length === 3);
  const c2 = await games.games('chesscom', 'Tester', { max: 5, before: c1.games[2].end_time * 1000 });
  check('Chess.com: older games continue in the middle of a month', c2.games.map((g: { uuid: string }) => g.uuid).join() === '11-1,10-2,10-1' && !c2.more);
  check('no personal details are sent', !/@|tester/i.test(agent));
  limited = true;
  check('too many requests is reported', (await code(games.player('lichess', 'tester'))) === 'too-many');
  asked.length = 0;
  check('and the site is left alone for a minute', (await code(games.player('lichess', 'tester'))) === 'too-many' && asked.length === 0);
  server.closeAllConnections();
  server.close();
  check('no connection is reported', (await code(createGames({ fetch, lichess: base }).player('lichess', 'tester'))) === 'offline');
}

// ---------- Saved reviews ----------
{
  const folder = mkdtempSync(join(tmpdir(), 'pathway-'));
  const saves = createSaves(folder, '1.0.0');
  check('no saved reviews at first', saves.load('game-reviews') === null);
  saves.save('game-reviews', '{"reviews":[]}');
  saves.save('game-reviews', '{"reviews":[1]}');
  check('reviews are saved without backups', saves.load('game-reviews') === '{"reviews":[1]}' && !readdirSync(folder).includes('backups'));
}

// ---------- The review ----------
{
  check('checkmate is worth everything', whiteChances(finished(lineFromSan(['f3', 'e5', 'g4', 'Qh4#']).main[3].fenAfter)!) === 0);

  // Real Stockfish results for four games, saved so the test is quick.
  const fixtures = JSON.parse(readFileSync(join(root, 'tests/fixtures/reviewed-games.json'), 'utf8')) as { pgn: string; me: Side; evals: (Omit<PosEval, 'pv'> & { pv: string })[] }[];
  const reviews: Review[] = fixtures.map((f) => buildReview(fromPgn(f.pgn, f.me)!, f.evals.map((e) => ({ ...e, pv: e.pv.split(' ').filter(Boolean) }))));
  const [blackburne, legal, sicilian, elephant] = reviews;
  const why = (r: Review, ply: number) => r.moves[ply].explanation;

  check('a hanging piece: 21.Ne7+', why(sicilian, 40)?.tag === 'hung' && why(sicilian, 40)!.problem.includes("After 21...Qxe7, you've lost a knight."));
  check('a threat that was ignored: 22.g3', why(sicilian, 42)?.tag === 'left' && why(sicilian, 42)!.better.includes('22.Qb3'));
  check('a trap: 6.Nxd5 loses a knight for a pawn', why(elephant, 10)?.tag === 'hung' && why(elephant, 10)!.problem.includes("9.Kxd2 Kxd8, you've lost a knight for a pawn"));
  check('allowing mate: 5...Bxd1', why(legal, 9)?.tag === 'mate-allowed' && why(legal, 9)!.problem.includes('6.Bxf7+ Ke7 7.Nd5#'));
  check('allowing mate in one: 7.Be2', why(blackburne, 12)!.problem.includes('**7...Nf3#**'));
  check("the opponent's missed chance: 28...Ke7", why(elephant, 55)?.tag === 'win-missed' && why(elephant, 55)!.better.includes('28...Rxe5'));
  check('taking back is not called winning a piece', sicilian.moves[30].san === 'Qxe3' ? sicilian.moves[30].point === 'takes back on e3' : false);
  check('good moves get a reason', legal.moves[2].point === 'develops their knight' && sicilian.moves[18].point!.includes('king to safety'));
  check('lessons name the moves', sicilian.lessons[0].title === 'Check what can be taken' && sicilian.lessons[0].text.includes('21.Ne7+, 22.g3 and 24.Nxf7+'));
  check('accuracy: the better side scores higher', blackburne.accuracy.black! > blackburne.accuracy.white! && legal.accuracy.white! > legal.accuracy.black!);
  check('every text is complete', reviews.every((r) => r.moves.every((m) => !/undefined|NaN|\[object/.test(JSON.stringify([m.explanation, m.point])))));
  check('a pattern over several games', commonMistake(reviews)?.name === 'losing material to a direct reply' && commonMistake(reviews.slice(0, 2)) === null);

  // The time part, with clocks.
  const g = { ...sicilian.game, time: { initial: 600, increment: 0 }, clocks: sicilian.game.moves.map((_, i) => 600 - Math.floor(i / 2) * 2) };
  const timed = buildReview(g, sicilian.evals);
  check('rushed mistakes are noticed', timed.lessons.some((l) => l.title.startsWith('Slow down')) && timed.moves[2].spent === 2);

  // ---------- Opening knowledge ----------
  const course = (id: string): Course => JSON.parse(readFileSync(join(root, 'courses', `${id}.json`), 'utf8'));
  const italian = [course('italian-game'), course('italian-game-black'), course('ruy-lopez')];
  const leave = (moves: string, side: Side) => {
    const sans = moves.split(' ');
    const line = lineFromSan(sans);
    return findDeparture([line.startFen, ...line.main.map((m) => m.fenAfter)], sans, side, italian, () => false);
  };
  const you = leave('e4 e5 Nf3 Nc6 Bc4 Bc5 h4 Nf6', 'white');
  check('you left the course', you?.who === 'you' && you.ply === 6 && you.course.id === 'italian-game' && !!you.courseMove?.text);
  const them = leave('e4 e5 Nf3 Nc6 Bc4 a5 O-O', 'white');
  check('the opponent left the course', them?.who === 'opponent' && them.ply === 5);
  const whole = course('italian-game').lines[0].moves.map((m) => m.san);
  check('the line ended', leave([...whole].join(' '), 'white')?.who === 'line-ended');
  check('an opening without a course', leave('a3 a6', 'white') === null);
}

console.log(failed ? `\n${failed} check(s) failed` : '\nAll analysis checks passed');
process.exit(failed ? 1 : 0);

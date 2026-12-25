// Tests playing against Stockfish: its strength at every rating, the opening
// moves, the player's own rating, and the finished game's review.
// Run: npm run test-play
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';
import type { PosEval } from '../src/analysis/evals.ts';
import { fromPgn, type Side } from '../src/analysis/games.ts';
import { buildReview } from '../src/analysis/review.ts';
import { openings } from '../src/library/openings.ts';
import { bookMoves } from '../src/play/book.ts';
import { chooseMove, scoreMoves, type Port } from '../src/play/opponent.ts';
import { addMove, getPlayGame, readPlayGame, replay, resign, startGame, toGame, worthReviewing } from '../src/play/playStore.ts';
import { myLevel, stockfishLevel } from '../src/play/rating.ts';
import { clampElo, habits, moveChances, pickWeighted, toLichess, worth, type Candidate } from '../src/play/strength.ts';
import { mistakesIn } from '../src/puzzles/mistakes.ts';
import { getSettings, type Settings } from '../src/settings/settings.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { createGames } = require('../electron/games.cjs');

let failed = 0;
const check = (name: string, ok: boolean) => {
  console.log(`${ok ? '✓' : '✗'} ${name}`);
  if (!ok) failed++;
};
/** Always the same "random" numbers, so the test can't fail by chance. */
const dice = (seed = 1) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

// ---------- Ratings ----------
{
  check('a Chess.com rating becomes a higher Lichess one', toLichess(815, 'chesscom') === 1290 && toLichess(1500, 'chesscom') === 1795);
  check('a Lichess rating stays', toLichess(1234, 'lichess') === 1234);
  const all = Array.from({ length: 57 }, (_, i) => toLichess(200 + i * 50, 'chesscom'));
  check('higher is always stronger, also outside the table', all.every((n, i) => i === 0 || n > all[i - 1]) && all[0] > 400 && all[0] < 1000);
  check('ratings stay within limits', clampElo(5) === 200 && clampElo(9999) === 3000 && clampElo(812.4) === 812);
  const levels = [400, 800, 1200, 1600, 2000].map(habits);
  check('stronger players choose more carefully', levels.every((h, i) => i === 0 || (h.spread < levels[i - 1].spread && h.careless < levels[i - 1].careless)));

  const base = getSettings();
  const s = (play: Partial<Settings['play']>, accounts: Settings['accounts'] = {}): Settings => ({ ...base, accounts, play: { ...base.play, ...play } });
  const rated = (username: string, rating: number, games: number) => ({ username, rating, games, kind: 'rapid', at: 1 });
  check('no account: the typed rating is matched', stockfishLevel(s({ own: 850 })).elo === 850 && base.play.match && base.play.own === 800);
  check('an account: its rating is matched', stockfishLevel(s({ ratings: { lichess: rated('Me', 1111, 50) } }, { lichess: 'Me' })).elo === 1111);
  check('not the rating of an account that was disconnected', stockfishLevel(s({ ratings: { lichess: rated('Old', 1111, 50) } }, { lichess: 'New' })).elo === 800);
  const both = myLevel(s({ ratings: { lichess: rated('Me', 1111, 5), chesscom: rated('Me', 790, 80) } }, { lichess: 'Me', chesscom: 'Me' }));
  check('two accounts: the one played most', both.elo === 790 && both.scale === 'chesscom');
  check('a custom Elo wins from the account', stockfishLevel(s({ match: false, custom: 1700, ratings: { lichess: rated('Me', 1111, 5) } }, { lichess: 'Me' })).elo === 1700);
}

// ---------- Reading the rating from the sites ----------
{
  const answers: Record<string, unknown> = {
    '/api/user/Rapid': { id: 'rapid', perfs: { blitz: { games: 900, rating: 900 }, rapid: { games: 40, rating: 1010 } } },
    '/api/user/Blitz': { id: 'blitz', perfs: { blitz: { games: 300, rating: 905 }, rapid: { games: 2, rating: 1500, prov: true } } },
    '/api/user/New': { id: 'new', perfs: { rapid: { games: 0, rating: 1500, prov: true } } },
    '/pub/player/tester/stats': { chess_rapid: { last: { rating: 805 }, record: { win: 10, loss: 9, draw: 1 } }, chess_blitz: { last: { rating: 600 }, record: { win: 90, loss: 99, draw: 1 } } },
    '/pub/player/none/stats': {},
  };
  const server = createServer((req, res) => {
    const a = answers[req.url!];
    res.writeHead(a ? 200 : 404).end(JSON.stringify(a ?? {}));
  });
  await new Promise<void>((r) => server.listen(0, r));
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  const games = createGames({ fetch, lichess: base, chesscom: base });
  const get = async (site: string, name: string) => JSON.stringify(await games.rating(site, name));
  check('Lichess: rapid counts when it is played enough', (await get('lichess', 'Rapid')) === '{"rating":1010,"kind":"rapid","games":40}');
  check('Lichess: otherwise blitz', (await get('lichess', 'Blitz')) === '{"rating":905,"kind":"blitz","games":300}');
  check('Lichess: a new account has no rating', (await get('lichess', 'New')) === '{}');
  check('Chess.com: rapid', (await get('chesscom', 'Tester')) === '{"rating":805,"kind":"rapid","games":20}');
  check('Chess.com: no games yet', (await get('chesscom', 'none')) === '{}');
  server.closeAllConnections();
  server.close();
}

// ---------- Choosing moves ----------
{
  const m = (uci: string, glance: number, deep = glance): Candidate => ({ uci, glance: { cp: glance }, deep: { cp: deep } });
  const list = [m('good', 50), m('fine', 20), m('trap', 200, -400), m('awful', -900)];
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  const low = moveChances(list, 800);
  const high = moveChances(list, 1900);
  check('chances add up to 1', Math.abs(sum(low) - 1) < 1e-9 && Math.abs(sum(high) - 1) < 1e-9);
  check('an awful move is rare, and rarer for a stronger player', low[3] < 0.1 && high[3] < low[3] / 2);
  check('mate is worth more than any material, quick mates most', worth({ mate: 1 }) > worth({ mate: 4 }) && worth({ mate: 9 }) > worth({ cp: 2500 }) && worth({ mate: -1 }) < worth({ mate: -5 }) && worth({ mate: -9 }) < worth({ cp: -2500 }));
  const ahead = [m('repeat', 900), m('progress', 880)];
  check('when ahead, it avoids repeating', moveChances(ahead, 1500, (u) => u === 'repeat')[0] < 0.2);
  check('picking by weight', pickWeighted(['a', 'b'], [1, 3], 0.2) === 'a' && pickWeighted(['a', 'b'], [1, 3], 0.3) === 'b' && pickWeighted(['a', 'b'], [1, 3], 0.9999999) === 'b');
  check('opening moves come from named openings', bookMoves(['e4']).has('c5') && bookMoves(['e4', 'e5', 'Nf3']).get('Nc6')! > bookMoves(['e4', 'e5', 'Nf3']).get('f5')! && bookMoves(['e4', 'e5', 'Ke2', 'Ke7', 'Kd3']).size === 0);
}

// ---------- With the real engine ----------
{
  let hear: (line: string) => void = () => {};
  const engine = await new Promise<{ processCommand: (c: string) => void; terminate: () => void }>((resolve) => {
    const e = require('stockfish')('lite-single', (line: string) => {
      if (line === 'uciok') resolve(e);
      hear(line);
    });
    e.processCommand('uci');
  });
  const port: Port = { send: (c) => engine.processCommand(c), listen: (l) => { hear = l; } };
  const start = await scoreMoves(port, 'position startpos');
  check('every legal move gets a score', start.length === 20 && start.every((c) => c.glance.cp !== undefined && c.deep.cp !== undefined));

  const legal = (sans: string[], uci: string) => new Chess(replay(sans)!.moves.at(-1)?.fenAfter).moves({ verbose: true }).some((x) => x.from + x.to + (x.promotion ?? '') === uci);
  const sicilian = 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be2 e6 O-O Be7 f4 O-O Be3 Nc6'.split(' ');
  const picks: string[] = [];
  for (const level of [300, 1000, 1900, 2000, 2800]) picks.push(await chooseMove(port, sicilian, level, dice(level)));
  check('a legal move at every level', picks.every((u) => legal(sicilian, u)));

  // White can mate at once with Qxf7#.
  const mate = 'e4 e5 Qh5 Nc6 Bc4 Nf6'.split(' ');
  const found = async (level: number) => {
    const cs = await scoreMoves(port, `position fen ${replay(mate)!.moves.at(-1)!.fenAfter}`);
    return moveChances(cs, level)[cs.findIndex((c) => c.uci === 'h5f7')];
  };
  const [weak, strong] = [await found(700), await found(1900)];
  console.log(`  finds mate in one: ${Math.round(weak * 100)}% at 700, ${Math.round(strong * 100)}% at 1900`);
  check('an easy mate in one is nearly always found', weak > 0.8 && strong > weak);
  engine.terminate();
}

// ---------- A whole game ----------
{
  // Somewhere to save, as in the app.
  let savedText = '';
  Object.assign(globalThis, { window: { pathway: { store: { load: () => null, save: (name: string, text: string) => { if (name === 'play') savedText = text; return true; } }, progress: { load: () => null, save: () => true } } } });
  check('checkmate ends the game', replay(['f3', 'e5', 'g4', 'Qh4#'])?.result?.winner === 'black');
  check('three times the same position is a draw', replay('Nf3 Nf6 Ng1 Ng8 Nf3 Nf6 Ng1 Ng8'.split(' '))?.result?.ending === 'by repetition');
  check('an illegal move is refused', replay(['e5']) === null);
  check('some named lines end in checkmate, and the app leaves those out', openings.some((o) => o.moves.at(-1)!.endsWith('#')));

  const setup = { side: 'white' as Side, elo: 800, scale: 'chesscom' as const, rating: 790, opening: 'Italian Game', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'] };
  const g = startGame(setup);
  addMove(g.id, 5, 'Bc5');
  addMove(g.id, 5, 'Nf6');
  check('a late answer is ignored', getPlayGame()!.moves.join(' ') === 'e4 e5 Nf3 Nc6 Bc4 Bc5');
  addMove(g.id, 6, 'Ke3');
  check('an illegal move changes nothing', getPlayGame()!.moves.length === 6);
  check('nothing to review without moves of your own', !worthReviewing(getPlayGame()!));
  for (const [i, san] of ['c3', 'Nf6', 'd4'].entries()) addMove(g.id, 6 + i, san);
  resign(g.id);
  const done = getPlayGame()!;
  const game = toGame(done);
  check('resigning gives the point to Stockfish', done.result?.winner === 'black' && worthReviewing(done));
  check('the game as Analysis sees it', game.me === 'white' && game.white.rating === 790 && game.black.name === 'Stockfish' && game.black.rating === 800 && game.given === 5);
  addMove(g.id, 9, 'exd4');
  check('no moves after the end', getPlayGame()!.moves.length === 9);
  check('a saved game can be read back', readPlayGame(JSON.parse(savedText))?.game?.id === g.id);
  check('a damaged one is dropped', readPlayGame({ game: { ...done, moves: ['e5'] } })?.game === null && readPlayGame('x')?.game === null);
}

// ---------- The review ----------
{
  const f = (JSON.parse(readFileSync(join(root, 'tests/fixtures/reviewed-games.json'), 'utf8')) as { pgn: string; me: Side; evals: (Omit<PosEval, 'pv'> & { pv: string })[] }[])[3];
  const evals = f.evals.map((e) => ({ ...e, pv: e.pv.split(' ').filter(Boolean) }));
  const game = fromPgn(f.pgn, f.me)!;
  const plain = buildReview(game, evals);
  const wrong = mistakesIn(plain);
  const given = wrong[0].ply + 1;
  const started = buildReview({ ...game, given }, evals);
  check('moves of the chosen opening are never your mistake', mistakesIn(started).every((m) => m.ply >= given) && mistakesIn(started).length === wrong.length - 1 && started.moves[wrong[0].ply].judgment === 'good');
  check('nor part of your accuracy', started.phases.reduce((n, p) => n + p.moves, 0) === plain.phases.reduce((n, p) => n + p.moves, 0) - Math.ceil(given / 2));
}

console.log(failed ? `\n${failed} check(s) failed` : '\nAll play checks passed');
process.exit(failed ? 1 : 0);

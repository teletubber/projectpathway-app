// Counts how often each move is played in the positions of our opening
// courses, in Lichess games between players near the owner's level, and writes
// src/repertoire/odds.txt. My Repertoire uses it to put the replies the player
// will really meet first. Only needed after adding courses or to change the
// level; the result is committed.
//
// Download (part of) a month of games from https://database.lichess.org
// (public domain, CC0); the first few hundred MB are plenty:
//   curl -r 0-499999999 -o games.zst https://database.lichess.org/standard/lichess_db_standard_rated_2026-11.pgn.zst
//   npx tsx tools/build-odds.mts games.zst        (Node 22.15 or newer)
//
// This is not in scripts/, because a change there makes GitHub re-check every course.
import { fstatSync, openSync, readdirSync, readFileSync, readSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zstdDecompressSync } from 'node:zlib';
import { Chess } from 'chess.js';
import { isOpeningCourse } from '../src/courses/sections.ts';
import type { Course } from '../src/courses/types.ts';
import { playLine } from '../src/courses/validate.ts';

/** Lichess ratings; both players must be inside. About 500 to 1000 on Chess.com. */
const LOWEST = 800;
const HIGHEST = 1200;
const MAX_PLIES = 30;
/** Positions met less often than this say too little. */
const MIN_GAMES = 20;
/** Rarer moves are left out to keep the file small. */
const MIN_SHARE = 0.005;

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const key = (fen: string) => fen.split(' ').slice(0, 4).join(' ');

// Every position in an opening course, with a number.
const fens: string[] = [];
const idOf = new Map<string, number>();
for (const f of readdirSync(join(root, 'courses')).filter((f) => f.endsWith('.json'))) {
  const course: Course = JSON.parse(readFileSync(join(root, 'courses', f), 'utf8'));
  if (!isOpeningCourse(course)) continue;
  for (const line of course.lines) {
    for (const m of playLine(line)) {
      for (const fen of [m.fenBefore, m.fenAfter]) {
        if (!idOf.has(key(fen))) {
          idOf.set(key(fen), fens.length);
          fens.push(fen);
        }
      }
    }
  }
}
const start = idOf.get(key(new Chess().fen()))!;
const counts = fens.map(() => new Map<string, number>());
/** Where each move leads: a position's number, or -1 when no course has it. */
const leads = fens.map(() => new Map<string, number>());

function follow(at: number, san: string): number {
  let to = leads[at].get(san);
  if (to === undefined) {
    const board = new Chess(fens[at]);
    board.move(san);
    to = idOf.get(key(board.fen())) ?? -1;
    leads[at].set(san, to);
  }
  return to;
}

let read = 0;
let used = 0;
const header = (game: string, name: string) => {
  const i = game.indexOf(`[${name} "`);
  return i < 0 ? '' : game.slice(i + name.length + 3, game.indexOf('"', i + name.length + 3));
};
function count(game: string) {
  read++;
  const inside = (elo: string) => Number(elo) >= LOWEST && Number(elo) < HIGHEST;
  if (!inside(header(game, 'WhiteElo')) || !inside(header(game, 'BlackElo'))) return;
  if (!/Blitz|Rapid|Classical/.test(header(game, 'Event'))) return;
  const body = game.slice(game.lastIndexOf(']\n') + 2);
  const moves = body.replace(/\{[^}]*\}/g, ' ').split(/\s+/).filter((t) => /^[a-hKQRBNO]/.test(t)).slice(0, MAX_PLIES);
  if (!moves.length) return;
  used++;
  let at = start;
  for (const token of moves) {
    const san = token.replace(/[?!]+$/, '');
    counts[at].set(san, (counts[at].get(san) ?? 0) + 1);
    at = follow(at, san);
    if (at < 0) break;
  }
}

/**
 * The games in the download. The file is a row of separately packed blocks,
 * each after a 12-byte header that ends with the block's size. A partial
 * download ends in the middle of a block, which is left out.
 */
function* games(path: string): Generator<string> {
  const file = openSync(path, 'r');
  const bytes = (at: number, length: number) => {
    const out = Buffer.alloc(length);
    readSync(file, out, 0, length, at);
    return out;
  };
  const end = fstatSync(file).size;
  let rest = '';
  for (let at = 0; at + 12 <= end;) {
    const head = bytes(at, 12);
    if (head.readUInt32LE(0) !== 0x184d2a50) throw new Error('This file is packed differently than expected');
    const size = head.readUInt32LE(8);
    if (at + 12 + size > end) break;
    const parts = (rest + zstdDecompressSync(bytes(at + 12, size)).toString('latin1')).split('\n\n[Event ');
    rest = parts.pop()!;
    for (const p of parts) yield p.startsWith('[Event ') ? p : `[Event ${p}`;
    at += 12 + size;
  }
}
for (const game of games(process.argv[2])) count(game);

const rows: string[] = [];
counts.forEach((moves, i) => {
  const total = [...moves.values()].reduce((a, b) => a + b, 0);
  if (total < MIN_GAMES) return;
  const kept = [...moves].filter(([, n]) => n > 1 && n / total >= MIN_SHARE).sort((a, b) => b[1] - a[1]);
  rows.push(`${key(fens[i])}|${total}|${kept.map(([san, n]) => `${san} ${n}`).join(' ')}`);
});
writeFileSync(join(root, 'src', 'repertoire', 'odds.txt'), rows.sort().join('\n') + '\n');
console.log(`${read} games read, ${used} at this level, ${rows.length} of ${fens.length} positions kept`);

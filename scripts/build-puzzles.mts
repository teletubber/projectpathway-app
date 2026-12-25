// Picks the app's puzzles from the Lichess puzzle database (CC0) and writes
// src/puzzles/puzzles.txt. Only needed to change the selection; the result is
// committed. Download https://database.lichess.org/lichess_db_puzzle.csv.zst,
// then run: npx tsx scripts/build-puzzles.mts lichess_db_puzzle.csv.zst (Node 22.15 or newer)
import { fstatSync, openSync, readSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zstdDecompressSync } from 'node:zlib';
import { THEMES } from '../src/puzzles/themes.ts';

const LOWEST = 400;
const HIGHEST = 2200;
/** Puzzles of any kind per 100 rating points. */
const PER_BAND = 700;
/** At least this many per theme and 200 rating points, when there are that many good ones. */
const PER_THEME = 60;

interface Row {
  id: string;
  fen: string;
  moves: string;
  rating: number;
  themes: string[];
  /** Decides who comes first. Spread evenly, and the same on every run. */
  order: number;
}

const wanted = new Set(THEMES.map((t) => t.id));
/** A fixed pseudo-random number for an id. */
function hash(id: string): number {
  let h = 2166136261;
  for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

/**
 * The lines of the download. The file is a row of separately packed blocks,
 * each after a 12-byte header that ends with the block's size.
 */
function* lines(path: string): Generator<string> {
  const file = openSync(path, 'r');
  const read = (at: number, length: number) => {
    const bytes = Buffer.alloc(length);
    readSync(file, bytes, 0, length, at);
    return bytes;
  };
  const end = fstatSync(file).size;
  let rest = '';
  for (let at = 0; at < end;) {
    const header = read(at, 12);
    if (header.readUInt32LE(0) !== 0x184d2a50) throw new Error('This file is packed differently than expected');
    const size = header.readUInt32LE(8);
    const text = rest + zstdDecompressSync(read(at + 12, size)).toString('latin1');
    const last = text.lastIndexOf('\n');
    yield* text.slice(0, last).split('\n');
    rest = text.slice(last + 1);
    at += 12 + size;
  }
}

const rows: Row[] = [];
let read = 0;
for (const line of lines(process.argv[2])) {
  // PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,OpeningTags
  const [id, fen, moves, rating, deviation, popularity, plays, themes] = line.split(',');
  if (id === 'PuzzleId') continue;
  read++;
  const r = Number(rating);
  if (!(r >= LOWEST && r < HIGHEST) || Number(deviation) > 90 || Number(popularity) < 90 || Number(plays) < 1000) continue;
  const list = moves.split(' ');
  // The board always promotes to a queen; very long solutions are no fun at this level.
  if (list.length > 10 || list.some((m, i) => i % 2 === 1 && m.length === 5 && m[4] !== 'q')) continue;
  const known = themes.split(' ').filter((t) => wanted.has(t));
  if (!known.length) continue;
  rows.push({ id, fen, moves, rating: r, themes: known, order: hash(id) });
}
rows.sort((a, b) => a.order - b.order);

const chosen = new Map<string, Row>();
const bands = new Map<number, number>();
for (const r of rows) {
  const band = Math.floor(r.rating / 100);
  if ((bands.get(band) ?? 0) >= PER_BAND) continue;
  bands.set(band, (bands.get(band) ?? 0) + 1);
  chosen.set(r.id, r);
}
for (const theme of wanted) {
  const have = new Map<number, number>();
  const band = (r: Row) => Math.floor(r.rating / 200);
  const add = (r: Row) => have.set(band(r), (have.get(band(r)) ?? 0) + 1);
  for (const r of chosen.values()) if (r.themes.includes(theme)) add(r);
  for (const r of rows) {
    if (!r.themes.includes(theme) || chosen.has(r.id) || (have.get(band(r)) ?? 0) >= PER_THEME) continue;
    chosen.set(r.id, r);
    add(r);
  }
}

const out = [...chosen.values()].sort((a, b) => a.rating - b.rating || a.order - b.order);
const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'puzzles', 'puzzles.txt');
writeFileSync(file, out.map((r) => [r.id, r.fen, r.moves, r.rating, r.themes.join(' ')].join('|')).join('\n') + '\n');
console.log(`${read} puzzles read, ${rows.length} good ones, ${out.length} chosen`);
for (const t of THEMES) console.log(`${t.name}: ${out.filter((r) => r.themes.includes(t.id)).length}`);

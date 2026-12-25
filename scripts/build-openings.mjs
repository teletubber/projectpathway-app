// Builds src/data/openings.generated.json from the Lichess TSV files:
// every opening with its ECO code, name, moves (SAN) and final position.
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = join(root, 'data', 'lichess-openings');
const outDir = join(root, 'src', 'data');

const openings = [];
for (const file of readdirSync(srcDir).filter((f) => f.endsWith('.tsv')).sort()) {
  const rows = readFileSync(join(srcDir, file), 'utf8').trim().split('\n').slice(1);
  for (const row of rows) {
    const [eco, name, pgn] = row.split('\t');
    const chess = new Chess();
    chess.loadPgn(pgn);
    const verbose = chess.history({ verbose: true });
    const last = verbose[verbose.length - 1];
    openings.push({ eco, name, moves: verbose.map((m) => m.san), fen: chess.fen(), last: [last.from, last.to] });
  }
}

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'openings.generated.json'), JSON.stringify(openings));
console.log(`Built ${openings.length} openings`);

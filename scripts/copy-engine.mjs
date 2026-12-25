// Copies the Stockfish WebAssembly engine into public/engine so it ships
// with the app and works offline.
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'node_modules', 'stockfish', 'bin');
const dest = join(root, 'public', 'engine');
mkdirSync(dest, { recursive: true });

const files = [
  // Full-strength engine, multi-threaded. The app:// protocol makes the
  // window cross-origin isolated, which this build needs.
  'stockfish-19.js',
  'stockfish-19.wasm',
  // Small single-threaded fallback in case isolation is ever missing.
  'stockfish-19-lite-single.js',
  'stockfish-19-lite-single.wasm',
];
for (const f of files) copyFileSync(join(src, f), join(dest, f));
console.log(`Copied ${files.length} engine files to public/engine`);

// Accuracy check for every course (see BRIEF.md, "Accuracy checks").
//
//   npm run check-courses                 check all courses
//   npm run check-courses -- italian-game check one course
//   npm run check-courses -- --depth 20   deeper engine search
//
// 1. Format and legality: required fields, every move legal (chess.js),
//    every move explained.
// 2. Engine: Stockfish on every position. Flags any move for our side that
//    loses more than 0.7 pawns compared with Stockfish's best move, and any
//    line whose final position contradicts the line's "verdict".
//    A flag can be kept on purpose by adding an "engineNote" explaining it.
// 3. Names: the course's opening (and any line's "opening") match the
//    Lichess dataset, with the same moves.
// 4. Writes courses/reports/<id>.md. The "## Changes" section of an
//    existing report is kept, so write what you changed there.
//
// Exits with code 1 if anything is unresolved.
import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';
import { lineStart, moveLabel, resolveLine, validateCourse } from '../src/courses/validate.ts';
import type { Course, CourseLine, Verdict } from '../src/courses/types.ts';
import { NodeEngine, type NodeEval } from './engine-node.mts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const coursesDir = process.env.COURSES_DIR ?? join(root, 'courses');
const reportsDir = join(coursesDir, 'reports');

const args = process.argv.slice(2);
const depthArg = args.indexOf('--depth');
const DEPTH = depthArg >= 0 ? Number(args[depthArg + 1]) : 18;
const only = args.filter((a, i) => !a.startsWith('--') && (depthArg < 0 || i !== depthArg + 1));
const LOSS_LIMIT = 70; // centipawns

// Lowest acceptable end-of-line evaluation (pawns, our point of view) per verdict.
const VERDICT_FLOOR: Record<Verdict, number> = {
  'good-for-us': -0.3,
  equal: -0.7,
  playable: -1.5,
  'bad-for-us': -Infinity,
};

// ---- Lichess names ----------------------------------------------------------
const lichess = new Map<string, string[][]>(); // name -> list of move lists
for (const f of readdirSync(join(root, 'data', 'lichess-openings')).filter((f) => f.endsWith('.tsv'))) {
  for (const row of readFileSync(join(root, 'data', 'lichess-openings', f), 'utf8').trim().split('\n').slice(1)) {
    const [, name, pgn] = row.split('\t');
    const c = new Chess();
    c.loadPgn(pgn);
    lichess.set(name, [...(lichess.get(name) ?? []), c.history()]);
  }
}
const familyNames = new Set([...lichess.keys()].map((n) => n.split(':')[0]));
const positionKey = (fen: string) => fen.split(' ').slice(0, 4).join(' ');

function checkName(name: string, lineMoves: string[]): string | null {
  const known = lichess.get(name);
  if (!known) {
    return familyNames.has(name) ? null : `"${name}" is not a name in the Lichess openings list`;
  }
  // The line must pass through one of the Lichess positions for this name.
  const c = new Chess();
  const seen = new Set([positionKey(c.fen())]);
  for (const m of lineMoves) {
    c.move(m);
    seen.add(positionKey(c.fen()));
  }
  const reached = known.some((moves) => {
    const k = new Chess();
    moves.forEach((m) => k.move(m));
    return seen.has(positionKey(k.fen()));
  });
  return reached ? null : `the moves never reach the "${name}" position (Lichess: ${known.map((m) => m.join(' ')).join(' / ')})`;
}

// ---- Engine helpers ---------------------------------------------------------
const engine = new NodeEngine();
const cache = new Map<string, NodeEval>();
// Saved evaluations, so a re-check only runs Stockfish on positions it has
// never seen at this depth (one JSON object per line: {k, e}). The file name
// carries the Stockfish version and depth, so a new engine or another depth
// starts a fresh file. ENGINE_CACHE=off turns it off.
const sfVersion: string = JSON.parse(readFileSync(join(root, 'node_modules', 'stockfish', 'package.json'), 'utf8')).version;
const cacheFile =
  process.env.ENGINE_CACHE === 'off' ? null : join(root, 'engine-cache', `stockfish-${sfVersion}-depth-${DEPTH}.jsonl`);
if (cacheFile && existsSync(cacheFile)) {
  for (const row of readFileSync(cacheFile, 'utf8').split('\n')) {
    if (!row) continue;
    try {
      const { k, e } = JSON.parse(row);
      cache.set(k, e);
    } catch {
      // a half-written last line from an interrupted run: skip it
    }
  }
}
const savedAtStart = cache.size;
async function evalFen(fen: string): Promise<NodeEval> {
  const key = positionKey(fen);
  if (!cache.has(key)) {
    const e = await engine.evaluate(fen, DEPTH);
    cache.set(key, e);
    if (cacheFile) {
      mkdirSync(dirname(cacheFile), { recursive: true });
      appendFileSync(cacheFile, JSON.stringify({ k: key, e: { ...e, pv: e.pv.slice(0, 8) } }) + '\n');
    }
  }
  return cache.get(key)!;
}
const pawns = (cp: number) => {
  if (Math.abs(cp) >= 90000) return cp > 0 ? 'mate for us' : 'mate against us';
  const p = cp / 100;
  return `${p > 0 ? '+' : ''}${p.toFixed(1)}`;
};
function uciToSan(fen: string, uci?: string): string {
  if (!uci || uci === '(none)') return '?';
  try {
    return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
  } catch {
    return uci;
  }
}

// ---- Checking one course ----------------------------------------------------
interface Finding {
  line: string;
  where: string;
  problem: string;
  note?: string;
}

async function checkCourse(file: string) {
  const id = file.replace(/\.json$/, '');
  const errors: string[] = [];
  const flags: Finding[] = [];
  let course: Course;
  try {
    course = JSON.parse(readFileSync(join(coursesDir, file), 'utf8'));
  } catch (e) {
    return { id, title: id, errors: [`Not valid JSON: ${(e as Error).message}`], flags, positions: 0 };
  }
  errors.push(...validateCourse(course, id));
  if (errors.length) return { id, title: course.title ?? id, errors, flags, positions: 0 };

  // Names. A system such as the London is played against many replies, so the
  // course name only has to be reached by one of its lines, not the first.
  // Midgame and endgame courses start from set positions and have no name to check.
  const lineProblems = course.section ? [null] : course.lines.map((l) => checkName(course.opening, l.moves.map((m) => m.san)));
  const nameProblem = lineProblems.some((p) => p === null) ? null : lineProblems[0];
  if (nameProblem) errors.push(`Course opening: ${nameProblem}`);
  for (const line of course.lines) {
    if (line.opening) {
      const p = checkName(line.opening, line.moves.map((m) => m.san));
      if (p) errors.push(`Line "${line.id}": ${p}`);
    }
  }

  // Engine
  const ourSign = (fen: string) => ((fen.split(' ')[1] === 'w') === (course.side === 'white') ? 1 : -1);
  let positions = 0;
  // Midgame and endgame courses often end with a big win. Past ten pawns the
  // size no longer means anything (a mate in 12 or +9 are the same to us), so
  // scores stop there. A win thrown away still shows as a big loss.
  const cap = (cp: number) => (course.section ? Math.max(-1000, Math.min(1000, cp)) : cp);
  for (const line of course.lines as CourseLine[]) {
    const moves = resolveLine(course, line);
    let afterMistake = false;
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      if (!m.ours) continue;
      // After a deliberate mistake the game is already lost; the rest of the
      // line just shows the punishment, so only the mistakes are checked.
      if (afterMistake && !m.mistake) continue;
      if (m.mistake) afterMistake = true;
      const before = await evalFen(m.fenBefore); // our point of view (we are to move)
      const after = await evalFen(m.fenAfter); // opponent to move
      positions += 2;
      const best = cap(before.score);
      const played = cap(-after.score);
      const loss = best - played;
      const bestSan = uciToSan(m.fenBefore, before.best);
      const where = moveLabel(i, m.san, lineStart(line)).replace(' ', '');
      const note = line.moves[i].engineNote;
      if (m.mistake) {
        if (loss < LOSS_LIMIT)
          flags.push({ line: line.id, where, problem: `marked as a mistake, but Stockfish thinks it's fine (${pawns(best)} → ${pawns(played)})`, note });
      } else if (loss > LOSS_LIMIT && bestSan !== m.san) {
        const mateInvolved = Math.abs(best) >= 90000 || Math.abs(played) >= 90000;
        const amount = mateInvolved ? 'is much worse' : `loses ${(loss / 100).toFixed(1)} pawns`;
        flags.push({
          line: line.id,
          where,
          problem: `${amount} compared with Stockfish's ${bestSan} (${pawns(best)} → ${pawns(played)})`,
          note,
        });
      }
    }
    const last = moves[moves.length - 1];
    const end = await evalFen(last.fenAfter);
    positions += 1;
    const endForUs = end.score * ourSign(last.fenAfter);
    const floor = VERDICT_FLOOR[line.verdict];
    if (endForUs / 100 < floor)
      flags.push({ line: line.id, where: 'end of line', problem: `ends at ${pawns(endForUs)} for us, but the verdict is "${line.verdict}"`, note: line.engineNote });
    if (line.verdict === 'bad-for-us' && endForUs > 50)
      flags.push({ line: line.id, where: 'end of line', problem: `verdict is "bad-for-us" but Stockfish says ${pawns(endForUs)} for us`, note: line.engineNote });
  }
  return { id, title: course.title, errors, flags, positions };
}

function writeReport(r: Awaited<ReturnType<typeof checkCourse>>) {
  mkdirSync(reportsDir, { recursive: true });
  const path = join(reportsDir, `${r.id}.md`);
  let changes = '_None yet._';
  if (existsSync(path)) {
    const old = readFileSync(path, 'utf8');
    const at = old.indexOf('## Changes');
    if (at >= 0) changes = old.slice(at + '## Changes'.length).trim() || changes;
  }
  const open = r.flags.filter((f) => !f.note);
  const explained = r.flags.filter((f) => f.note);
  const ok = r.errors.length === 0 && open.length === 0;
  const lines = [
    `# Accuracy report: ${r.title}`,
    '',
    `Result: **${ok ? 'PASS' : 'FAIL'}**. Checked ${new Date().toISOString().slice(0, 10)} with Stockfish 19 at depth ${DEPTH}` +
      ` (${r.positions} position checks). A move is flagged if it loses more than ${LOSS_LIMIT / 100} pawns compared with Stockfish's choice.`,
    '',
    '## Format, legality and names',
    '',
    ...(r.errors.length ? r.errors.map((e) => `- ❌ ${e}`) : ['- ✅ All moves legal and explained; names match the Lichess list.']),
    '',
    '## Engine flags',
    '',
    ...(open.length ? open.map((f) => `- ❌ Line \`${f.line}\`, ${f.where}: ${f.problem}`) : ['- ✅ No unexplained flags.']),
    ...(explained.length
      ? ['', '### Flags kept on purpose', '', ...explained.map((f) => `- Line \`${f.line}\`, ${f.where}: ${f.problem}. **Why it stays:** ${f.note}`)]
      : []),
    '',
    '## Changes',
    '',
    changes,
    '',
  ];
  writeFileSync(path, lines.join('\n'));
  return ok;
}

// ---- Main -------------------------------------------------------------------
const files = existsSync(coursesDir)
  ? readdirSync(coursesDir).filter((f) => f.endsWith('.json') && (!only.length || only.includes(f.replace(/\.json$/, ''))))
  : [];
if (!files.length) {
  console.log('No courses to check.');
  process.exit(0);
}
await engine.init();
let allOk = true;
for (const f of files) {
  process.stdout.write(`Checking ${f} ... `);
  const r = await checkCourse(f);
  const ok = writeReport(r);
  allOk &&= ok;
  console.log(ok ? 'PASS' : 'FAIL');
  for (const e of r.errors) console.log(`  ✗ ${e}`);
  for (const fl of r.flags) console.log(`  ${fl.note ? '•' : '✗'} [${fl.line}] ${fl.where}: ${fl.problem}${fl.note ? ` (kept: ${fl.note})` : ''}`);
}
if (cacheFile) {
  console.log(`Engine: ${cache.size - savedAtStart} new positions evaluated; ${savedAtStart} were already saved in ${cacheFile.slice(root.length + 1)}.`);
}
engine.quit();
process.exit(allOk ? 0 : 1);

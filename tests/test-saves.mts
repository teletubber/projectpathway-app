// Checks that an update can't lose the player's progress. Run: npm run test-saves
// After releasing new lines: npm run test-saves -- --update
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { newlyEarned, achievements, unlocked } from '../src/achievements/achievements.ts';
import type { Course } from '../src/courses/types.ts';
import { isMasteredCourse, PERFECTS_FOR_MASTERY, practicable, recordLine, type Progress } from '../src/practice/progress.ts';
import { applyRenames, LINE_RENAMES } from '../src/practice/renames.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { createSaves } = createRequire(import.meta.url)('../electron/saves.cjs');

let failed = 0;
const check = (name: string, ok: boolean) => {
  console.log(`${ok ? '✓' : '✗'} ${name}`);
  if (!ok) failed++;
};

// Every line ever released must still exist (or be listed as renamed).
{
  const file = join(root, 'tests', 'fixtures', 'released-lines.json');
  const now = new Map<string, string[]>();
  for (const f of readdirSync(join(root, 'courses')).filter((f) => f.endsWith('.json'))) {
    const c: Course = JSON.parse(readFileSync(join(root, 'courses', f), 'utf8'));
    now.set(c.id, c.lines.map((l) => l.id));
  }
  const released: Record<string, string[]> = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const exists = (key: string) => {
    const [course, line] = key.split('|');
    return !!now.get(course)?.includes(line);
  };
  const gone = Object.entries(released)
    .flatMap(([c, lines]) => lines.map((l) => `${c}|${l}`))
    .filter((k) => !exists(LINE_RENAMES[k] ?? k));
  if (gone.length) console.log(`  Missing: ${gone.slice(0, 10).join(', ')}`);
  check('every released line still has its saved record', gone.length === 0);
  if (process.argv.includes('--update')) {
    for (const [c, lines] of now) released[c] = [...new Set([...(released[c] ?? []), ...lines])];
    const rows = Object.keys(released).sort().map((c) => `${JSON.stringify(c)}: ${JSON.stringify(released[c])}`);
    writeFileSync(file, `{\n${rows.join(',\n')}\n}\n`);
  }
}

// Crowns and achievements stay when a course grows.
{
  const course: Course = JSON.parse(readFileSync(join(root, 'courses', 'danish-gambit.json'), 'utf8'));
  const extra = { favorites: 0, customCourses: [] };
  const p: Progress = { version: 1, cards: {}, courses: {} };
  for (const l of course.lines.filter(practicable)) for (let i = 0; i < PERFECTS_FOR_MASTERY; i++) recordLine(p, course, l.id, true, '2026-12-20');
  newlyEarned(p, [course], extra)!(p);
  check('nothing is saved as earned twice', newlyEarned(p, [course], extra) === null);
  const grown = { ...course, lines: [...course.lines, { ...course.lines[1], id: 'brand-new' }] };
  check('a mastered course stays mastered when lines are added', isMasteredCourse(p, grown));
  check('its achievement stays unlocked', unlocked(achievements(p, [], extra).find((a) => a.id === 'royalty')!));
  const line = course.lines[0].id;
  applyRenames(p, { [`${course.id}|${line}`]: `${course.id}|renamed` });
  check('a renamed line keeps its Perfects', p.lines![`${course.id}|renamed`].perfects === PERFECTS_FOR_MASTERY && !p.lines![`${course.id}|${line}`]);
}

// The files themselves.
{
  const folder = mkdtempSync(join(tmpdir(), 'pathway-'));
  const file = join(folder, 'progress.json');
  const old = '{"version":1,"cards":{},"courses":{},"days":["2026-12-20"]}';
  check('a first start has no saved progress', createSaves(folder, '1.1.1').load('progress') === null);
  writeFileSync(file, old);
  const saves = createSaves(folder, '1.2.0');
  saves.backUpAll();
  check('progress from the previous version is read as it was', saves.load('progress') === old);
  check('it is backed up when the new version starts', readdirSync(join(folder, 'backups')).some((f) => f.includes('v1.2.0')));
  saves.save('progress', '{"version":1,"cards":{},"courses":{},"days":["2026-12-20","2026-12-21"]}');
  writeFileSync(file, '{"version":1,"ca');
  check('a damaged file is restored from the backup', saves.load('progress') === old && readFileSync(file, 'utf8') === old);
  check('the damaged file is kept', readdirSync(folder).some((f) => f.startsWith('progress.damaged-')));
  check('unknown names are refused', saves.save('../x', '{}') === false && saves.load('../x') === null);
}

console.log(failed ? `\n${failed} check(s) failed` : '\nAll save checks passed');
process.exit(failed ? 1 : 0);

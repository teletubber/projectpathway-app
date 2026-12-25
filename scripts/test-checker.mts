// Makes sure the accuracy check catches what it should, using the test
// courses in tests/fixtures/courses. Run: npm run test-checker
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, 'tests', 'fixtures', 'courses');
rmSync(join(dir, 'reports'), { recursive: true, force: true });
const run = spawnSync('npx', ['tsx', 'scripts/check-courses.mts', '--depth', '14'], {
  cwd: root,
  env: { ...process.env, COURSES_DIR: dir, ENGINE_CACHE: 'off' },
  encoding: 'utf8',
  shell: process.platform === 'win32',
});
console.log(run.stdout);

const report = (id: string) => readFileSync(join(dir, 'reports', `${id}.md`), 'utf8');
const expectations: [string, (r: string) => boolean][] = [
  ['checker exits with an error when a course fails', () => run.status === 1],
  ['clean course passes', () => report('good-sample').includes('**PASS**')],
  ['bad sacrifice is flagged', () => report('bad-sample').includes('4.Bxf7+: loses')],
  ['wrong ending verdict is flagged', () => report('bad-sample').includes('but the verdict is "good-for-us"')],
  ['wrong opening name is flagged', () => report('bad-sample').includes('never reach the "Ruy Lopez" position')],
  ['missing explanation is flagged', () => report('broken-format').includes('needs an explanation')],
  ['illegal move is flagged', () => report('broken-format').includes('illegal move')],
];
let failed = 0;
for (const [name, ok] of expectations) {
  const pass = ok(report('good-sample'));
  if (!pass) failed++;
  console.log(`${pass ? '✓' : '✗'} ${name}`);
}
process.exit(failed ? 1 : 0);

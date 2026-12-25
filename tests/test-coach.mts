// Tests what the coach is told and how it talks to Google (with a stand-in
// server). Run: npm run test-coach
import { mkdtempSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Chess } from 'chess.js';
import type { Search } from '../src/coach/analysis.ts';
import { askedMoves } from '../src/coach/findMoves.ts';
import { boardFacts, buildFacts, stepByStep, uncheckedMoves } from '../src/coach/prompt.ts';

const { createCoach } = createRequire(import.meta.url)('../electron/coach.cjs');

let failed = 0;
const check = (name: string, ok: boolean) => {
  console.log(`${ok ? '✓' : '✗'} ${name}`);
  if (!ok) failed++;
};

function line(...sans: string[]) {
  const chess = new Chess();
  const history = [chess.fen()];
  for (const s of sans) {
    chess.move(s);
    history.push(chess.fen());
  }
  return { history, moves: sans };
}

// Finding the moves a question is about
{
  const italian = line('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6');
  const at = (l: { history: string[]; moves: string[] }) => ({ history: l.history, played: l.moves });
  const found = (q: string, l = italian) => askedMoves(q, at(l)).moves.map((m) => m.san).join(' ');
  check('"why not Nxe5 here?"', found('why not Nxe5 here?') === 'Nxe5');
  check('lower case: "is nxe5 bad"', found('is nxe5 bad') === 'Nxe5');
  check('a move without its x: "Ne5"', found('What about Ne5?') === 'Nxe5');
  check('in words: "can my knight take the pawn on e5"', found('can my knight take the pawn on e5?') === 'Nxe5');
  check('in words: "should I castle"', found('should I castle now?') === 'O-O');
  check('0-0 with zeros', found('is 0-0 ok') === 'O-O');
  check('two moves: "Ng5 or d3"', found('Ng5 or d3?') === 'Ng5 d3');
  check('a move played earlier: "why was Bc4 good"', found('why was Bc4 good?') === 'Bc4');
  check('a square is not a move: "the pawn on e5"', found('who defends the pawn on e5?') === '' && askedMoves('who defends e5?', at(italian)).illegal.length === 0);
  check('a pawn move: "why not d4"', found('why not d4?') === 'd4');
  const queen = askedMoves('why not Qh7?', at(italian)).illegal;
  check('an impossible move is reported, with the reason', queen[0]?.move === 'Qh7' && queen[0].why.includes('no White queen can reach h7'));

  // The player's question: a move by the other side, or later in the line.
  const giuoco = line('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6', 'd4', 'exd4');
  const where = (q: string, l = giuoco) => askedMoves(q, at(l)).moves.map((m) => `${m.san}: ${m.when}`).join(' | ');
  check('a line in the question: "if I play cxd4 can they play Bxd4?"', where('if I play cxd4 can they play Bxd4?') === 'cxd4: possible now | Bxd4: after 6. cxd4');
  check('the other side\'s move: "what if they play Bb4+?"', where('what if they play Bb4?', line('e4', 'e5', 'Nf3', 'Nc6')).includes('Bb4: if Black could play it right now'));
  const next = new Chess(giuoco.history.at(-1)!);
  next.move('cxd4');
  const follow = askedMoves('and then Bxd4?', { ...at(giuoco), followUps: [{ fen: next.fen(), when: 'after 6. cxd4' }] }).moves[0];
  check('a move and the same reply: "Nxd4 Nxd4"', where('Nxd4 Nxd4') === 'Nxd4: possible now | Nxd4: after 6. Nxd4');
  check('a follow-up continues the last question\'s line', follow.when === 'after 6. cxd4');
}

// The facts
{
  const ctx = line('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6');
  const fen = ctx.history[ctx.history.length - 1];
  const engine: Search = async (f, o) => {
    const moves = new Chess(f).moves({ verbose: true });
    const first = o?.only?.[0] ?? (moves.find((m) => m.san === 'd3') ?? moves[0]).lan;
    return [{ cp: o?.only ? -150 : 20, depth: 18, pv: [first] }];
  };
  const { text: facts } = await buildFacts('why not Nxe5?', ctx, engine);
  check('the asked move is compared with the best one', facts.includes('4. Nxe5 (possible now)') && facts.includes('1.7 pawns worse') && facts.includes('4. d3'));
  const secret = await buildFacts('why not Nxe5?', { ...ctx, quiz: true }, engine);
  const quiz = secret.text;
  check('during a quiz the coach can only look up moves the player named', (await secret.check([['d3']])).includes('not available') && (await secret.check([['Nxe5', 'Nxe5']])).includes('4... Nxe5'));
  const open = await buildFacts('hm', ctx, engine);
  check('the coach can look up any line', (await open.check([['d4', 'exd4', 'Nxd4']])).includes("White's move 5. Nxd4 (after 4. d4 exd4)"));
  check('what a move does is spelled out', facts.includes('The knight on e5 now attacks') && facts.includes('knight e5 (attacked by knight c6)'));
  check('during a quiz the best move is left out', !quiz.includes('d3') && quiz.includes('kept secret') && quiz.includes('Nxe5'));
  check('attacked pieces are listed', boardFacts(fen).includes('White pawn e4: attacked by knight f6; NOT defended'));
  const steps = stepByStep(fen, ['f3e5', 'c6e5', 'd2d4']);
  check('lines are spelled out with what was lost', steps.includes('White Nxe5: knight f3 takes the pawn on e5') && steps.includes('White has lost a knight and Black has lost a pawn'));
  check('moves nobody checked are noticed', uncheckedMoves('Play **Nxe5** or Qh5+.', facts).join() === 'Qh5');
}

// Talking to Google
{
  type Mode = 'ok' | 'used-up' | 'hang' | 'busy' | 'cut' | 'check';
  const mode: Record<string, Mode> = {};
  const asked: string[] = [];
  const server = createServer((req, res) => {
    if (req.headers['x-goog-api-key'] !== 'good') {
      res.writeHead(400).end('{"error":{"details":[{"reason":"API_KEY_INVALID"}]}}');
      return;
    }
    if (req.url!.startsWith('/models?')) {
      const models = ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'];
      res.end(JSON.stringify({ models: models.map((m) => ({ name: `models/${m}`, supportedGenerationMethods: ['generateContent'] })) }));
      return;
    }
    const model = /models\/([^:]+)/.exec(req.url!)![1];
    asked.push(model);
    const piece = (text: string, end = false) => `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: 'secret', thought: true }, { text }] }, ...(end ? { finishReason: 'STOP' } : {}) }] })}\r\n\r\n`;
    const m = mode[model] ?? 'ok';
    if (m === 'hang') return;
    if (m === 'busy') res.writeHead(503).end('{}');
    else if (m === 'used-up') res.writeHead(429).end('{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"}');
    else if (m === 'check') res.end(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ functionCall: { name: 'check_moves', args: { lines: [['d4', 'exd4']] } } }] }, finishReason: 'STOP' }] })}\n\n`);
    else if (m === 'cut') res.end(piece('Half'));
    else {
      const all = Buffer.from(piece('Knight é ') + piece('good', true));
      // Split in the middle of a letter and of a line.
      const at = all.indexOf(0xc3) + 1;
      res.write(all.subarray(0, at));
      setTimeout(() => res.end(all.subarray(at)), 20);
    }
  });
  await new Promise<void>((r) => server.listen(0, r));
  const folder = mkdtempSync(join(tmpdir(), 'pathway-'));
  const safeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: (s: string) => Buffer.from([...s].reverse().join('')),
    decryptString: (b: Buffer) => [...b.toString()].reverse().join(''),
  };
  const coach = createCoach({ folder, fetch, safeStorage, base: `http://localhost:${(server.address() as AddressInfo).port}`, patience: 100, hanging: 300 });
  const ask = async () => {
    let text = '';
    asked.length = 0;
    const res = await coach.ask({ system: 's', messages: [{ role: 'player', text: 'q' }] }, (t: string) => (text += t), new AbortController().signal).catch((e: { code: string }) => ({ error: e.code }));
    return { ...res, text };
  };
  check('no key yet', (await ask()).error === 'no-key');
  check('a wrong key is refused', (await coach.setKey('bad').catch((e: { code: string }) => e.code)) === 'bad-key' && !coach.hasKey());
  await coach.setKey(' good\n');
  check('the key is not stored as plain text', coach.hasKey() && !readFileSync(join(folder, 'coach.json'), 'utf8').includes('good'));
  let r = await ask();
  check('the answer arrives whole, without the model\'s thoughts', r.text === 'Knight é good' && r.model === 'gemini-4-hydrogen');
  mode['gemini-4-hydrogen'] = 'check';
  check('the model can ask for moves to be checked', JSON.stringify((await ask() as { check?: string[][] }).check) === '[["d4","exd4"]]');
  mode['gemini-4-hydrogen'] = 'used-up';
  mode['gemini-3.8-flash'] = 'hang';
  r = await ask();
  check('a used-up and a hanging model are skipped', r.model === 'gemini-3.5-flash-lite' && asked.length === 3);
  await new Promise((r) => setTimeout(r, 400));
  mode['gemini-3.5-flash-lite'] = 'hang';
  check('models that all hang end in an error', (await ask()).error === 'timeout');
  mode['gemini-3.5-flash-lite'] = 'ok';
  await coach.setKey('good');
  mode['gemini-3.8-flash'] = 'used-up';
  await ask();
  await ask();
  check('used-up models are not asked again right away', asked.join() === 'gemini-3.5-flash-lite');
  mode['gemini-3.5-flash-lite'] = 'cut';
  check('a cut-off answer is reported', (await ask()).error === 'cut-off');
  mode['gemini-3.5-flash-lite'] = 'used-up';
  check('all used up is reported', (await ask()).error === 'used-up');
  coach.removeKey();
  check('the key can be removed', !coach.hasKey());
  server.closeAllConnections();
  server.close();
}

console.log(failed ? `\n${failed} check(s) failed` : '\nAll coach checks passed');
process.exit(failed ? 1 : 0);

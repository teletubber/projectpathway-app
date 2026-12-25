// Runs Stockfish over every position of a game, on a few engines at once so a
// game takes seconds instead of minutes. Separate from the evaluation bar's
// engine and the coach's.
import { finished, type PosEval } from './evals';

const DEPTH = 16;
const LONGEST_MS = 1500;
/** An engine that says nothing for this long has crashed. */
const HANGING_MS = 30000;

export async function evaluateGame(fens: string[], onProgress: (done: number) => void, signal: AbortSignal): Promise<PosEval[]> {
  const out: PosEval[] = new Array(fens.length);
  let next = 0;
  let done = 0;
  const count = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
  const workers: Worker[] = [];

  const runWorker = () =>
    new Promise<void>((resolve, reject) => {
      const w = new Worker(new URL('engine/stockfish-19-lite-single.js', document.baseURI));
      workers.push(w);
      let at = -1;
      let current: PosEval = { pv: [] };
      let timer: ReturnType<typeof setTimeout> | undefined;
      const fail = (message: string) => {
        clearTimeout(timer);
        reject(new Error(message));
      };
      const take = () => {
        clearTimeout(timer);
        for (;;) {
          if (signal.aborted || next >= fens.length) return resolve();
          at = next++;
          const over = finished(fens[at]);
          if (!over) break;
          out[at] = over;
          onProgress(++done);
        }
        current = { pv: [] };
        timer = setTimeout(() => fail('Stockfish did not answer'), HANGING_MS);
        w.postMessage(`position fen ${fens[at]}`);
        w.postMessage(`go depth ${DEPTH} movetime ${LONGEST_MS}`);
      };
      w.addEventListener('error', () => fail('Stockfish could not start'));
      w.addEventListener('message', (e: MessageEvent) => {
        const line = String(e.data);
        if (line === 'readyok') take();
        else if (line.startsWith('bestmove')) {
          out[at] = current;
          onProgress(++done);
          take();
        } else if (line.startsWith('info')) {
          const score = / score (cp|mate) (-?\d+)/.exec(line);
          const pv = / pv (.+)$/.exec(line);
          if (!score || !pv || /(upper|lower)bound/.test(line)) return;
          // Stockfish reports from the side to move; turn it into White's view.
          const sign = fens[at].split(' ')[1] === 'b' ? -1 : 1;
          current = { [score[1]]: sign * Number(score[2]), pv: pv[1].trim().split(/\s+/).slice(0, 10) };
        }
      });
      w.postMessage('uci');
      w.postMessage('setoption name Hash value 32');
      w.postMessage('isready');
    });

  const stop = () => workers.forEach((w) => w.terminate());
  try {
    await Promise.race([
      Promise.all(Array.from({ length: count }, runWorker)),
      new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(new DOMException('Stopped', 'AbortError')))),
    ]);
    return out;
  } finally {
    stop();
  }
}

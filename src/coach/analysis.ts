// Stockfish for the chess coach: a second, smaller engine that answers "how
// good is this move, and what happens next?" without disturbing the
// evaluation bar's engine.
import { Chess } from 'chess.js';

export interface EngineLine {
  /** Centipawns from White's point of view; undefined when a mate is found. */
  cp?: number;
  /** Mate in N from White's point of view (negative: Black mates). */
  mate?: number;
  depth: number;
  /** The expected moves, in UCI notation. */
  pv: string[];
}

export interface SearchOptions {
  /** How many different first moves to compare. */
  lines?: number;
  /** Only look at these first moves (UCI). */
  only?: string[];
  /** Longest time to think, in milliseconds. */
  time?: number;
}

export type Search = (fen: string, options?: SearchOptions) => Promise<EngineLine[]>;

const DEPTH = 18;

let worker: Worker | null = null;
let busy: Promise<unknown> = Promise.resolve();

function start(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('engine/stockfish-19-lite-single.js', document.baseURI));
  worker.postMessage('uci');
  return worker;
}

function run(fen: string, { lines = 1, only, time = 1500 }: SearchOptions): Promise<EngineLine[]> {
  return new Promise((resolve, reject) => {
    const w = start();
    const found: EngineLine[] = [];
    const sign = fen.split(' ')[1] === 'b' ? -1 : 1;
    const finish = () => {
      clearTimeout(timer);
      w.removeEventListener('message', onMessage);
    };
    // If the engine ever hangs, start a new one next time.
    const timer = setTimeout(() => {
      finish();
      w.terminate();
      worker = null;
      reject(new Error('Stockfish did not answer'));
    }, time + 20000);
    const onMessage = (e: MessageEvent) => {
      const line = String(e.data);
      if (line.startsWith('bestmove')) {
        finish();
        resolve(found.filter(Boolean));
        return;
      }
      const score = / score (cp|mate) (-?\d+)/.exec(line);
      const pv = / pv (.+)$/.exec(line);
      if (!line.startsWith('info') || !score || !pv || /(upper|lower)bound/.test(line)) return;
      const place = Number(/ multipv (\d+)/.exec(line)?.[1] ?? 1) - 1;
      found[place] = {
        [score[1]]: sign * Number(score[2]),
        depth: Number(/ depth (\d+)/.exec(line)?.[1] ?? 0),
        pv: pv[1].trim().split(/\s+/),
      };
    };
    w.addEventListener('message', onMessage);
    w.postMessage(`setoption name MultiPV value ${lines}`);
    w.postMessage('ucinewgame');
    w.postMessage(`position fen ${fen}`);
    w.postMessage(`go depth ${DEPTH} movetime ${time}${only ? ` searchmoves ${only.join(' ')}` : ''}`);
  });
}

/** Searches one position at a time, in the order asked. */
export const search: Search = (fen, options = {}) => {
  const next = busy.catch(() => {}).then(() => run(fen, options));
  busy = next;
  return next;
};

/** "4. Nxe5 Nxe5 5. d4", from engine moves. */
export function lineText(fen: string, uci: string[], max = 8): string {
  const chess = new Chess(fen);
  const out: string[] = [];
  for (const m of uci.slice(0, max)) {
    const number = chess.moveNumber();
    const white = chess.turn() === 'w';
    try {
      const { san } = chess.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] });
      out.push(white ? `${number}. ${san}` : out.length ? san : `${number}... ${san}`);
    } catch {
      break;
    }
  }
  return out.join(' ');
}

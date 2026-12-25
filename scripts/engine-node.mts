// Stockfish for Node scripts (the accuracy check). Same engine as the app.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

export interface NodeEval {
  /** Score in centipawns for the side to move. Mates are ±(100000 − 100·moves). */
  score: number;
  mate?: number;
  cp?: number;
  best?: string;
  pv: string[];
}

export class NodeEngine {
  private engine: { processCommand: (cmd: string) => void; terminate: () => void };
  private waiting: ((line: string) => void) | null = null;

  constructor(flavor = 'single') {
    this.engine = require('stockfish')(flavor, (line: string) => this.waiting?.(line));
  }

  private send(cmd: string) {
    this.engine.processCommand(cmd);
  }

  private until(test: (line: string) => boolean, onLine?: (line: string) => void): Promise<string> {
    return new Promise((resolve) => {
      this.waiting = (line) => {
        onLine?.(line);
        if (test(line)) {
          this.waiting = null;
          resolve(line);
        }
      };
    });
  }

  async init(hashMb = 128) {
    const ok = this.until((l) => l === 'uciok');
    this.send('uci');
    await ok;
    this.send(`setoption name Hash value ${hashMb}`);
    const ready = this.until((l) => l === 'readyok');
    this.send('isready');
    await ready;
  }

  async evaluate(fen: string, depth: number): Promise<NodeEval> {
    // Clear the hash table first, so a position gets the same score whatever
    // was analysed before it. Without this, the result of a borderline move
    // depended on which courses were checked earlier in the same run.
    this.send('ucinewgame');
    const ready = this.until((l) => l === 'readyok');
    this.send('isready');
    await ready;
    let last: NodeEval = { score: 0, pv: [] };
    const done = this.until(
      (l) => l.startsWith('bestmove'),
      (l) => {
        if (!l.startsWith('info') || !l.includes(' score ')) return;
        const pv = / pv (.+)$/.exec(l)?.[1].split(' ') ?? [];
        const mate = / score mate (-?\d+)/.exec(l);
        const cp = / score cp (-?\d+)/.exec(l);
        if (/ (upperbound|lowerbound)/.test(l)) return;
        if (mate) {
          const m = Number(mate[1]);
          last = { score: m > 0 ? 100000 - 100 * m : -100000 - 100 * m, mate: m, pv, best: pv[0] };
        } else if (cp) {
          last = { score: Number(cp[1]), cp: Number(cp[1]), pv, best: pv[0] };
        }
      },
    );
    this.send(`position fen ${fen}`);
    this.send(`go depth ${depth}`);
    const bestLine = await done;
    last.best = /bestmove (\S+)/.exec(bestLine)?.[1] ?? last.best;
    return last;
  }

  quit() {
    this.engine.terminate();
  }
}

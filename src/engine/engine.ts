// A small wrapper around the Stockfish WebAssembly engine, which runs in a
// background worker so the window never freezes while it thinks.

export interface Evaluation {
  /** Position the evaluation belongs to. */
  fen: string;
  /** Search depth reached. */
  depth: number;
  /** Centipawns from White's point of view (100 = one pawn). Undefined when a mate is found. */
  cp?: number;
  /** Mate in N moves from White's point of view: positive = White mates, negative = Black mates. 0 = already mate. */
  mate?: number;
  /** Best line in UCI notation (e.g. "e2e4"). */
  pv: string[];
  /** Set when the game is already over in this position. */
  result?: 'white-wins' | 'black-wins' | 'draw';
}

type Listener = (ev: Evaluation) => void;

const ENGINE_DEPTH = 22;

function pickEngineFile(): { file: string; threads: number } {
  const cores = navigator.hardwareConcurrency || 2;
  if (globalThis.crossOriginIsolated) {
    return { file: 'engine/stockfish-19.js', threads: Math.max(1, Math.min(4, cores - 1)) };
  }
  return { file: 'engine/stockfish-19-lite-single.js', threads: 1 };
}

class Engine {
  private worker: Worker | null = null;
  private ready: Promise<void> | null = null;
  private searching = false;
  private pendingFen: string | null = null;
  private currentFen: string | null = null;
  private listener: Listener | null = null;

  private start(): Promise<void> {
    if (this.ready) return this.ready;
    const { file, threads } = pickEngineFile();
    this.worker = new Worker(new URL(file, document.baseURI));
    this.ready = new Promise((resolve) => {
      const onReady = (e: MessageEvent) => {
        if (e.data === 'readyok') {
          this.worker!.removeEventListener('message', onReady);
          resolve();
        }
      };
      this.worker!.addEventListener('message', onReady);
    });
    this.worker.addEventListener('message', (e) => this.onLine(String(e.data)));
    this.send('uci');
    this.send(`setoption name Threads value ${threads}`);
    this.send('setoption name Hash value 64');
    this.send('isready');
    return this.ready;
  }

  private send(cmd: string) {
    this.worker?.postMessage(cmd);
  }

  private onLine(line: string) {
    if (line.startsWith('bestmove')) {
      this.searching = false;
      if (this.pendingFen) {
        const fen = this.pendingFen;
        this.pendingFen = null;
        this.go(fen);
      }
      return;
    }
    if (!line.startsWith('info') || this.pendingFen || !this.currentFen) return;
    if (!line.includes(' score ') || line.includes(' multipv 2')) return;

    const depth = Number(/ depth (\d+)/.exec(line)?.[1] ?? 0);
    const cpMatch = / score cp (-?\d+)/.exec(line);
    const mateMatch = / score mate (-?\d+)/.exec(line);
    const pv = / pv (.+)$/.exec(line)?.[1].trim().split(/\s+/) ?? [];
    // Stockfish reports from the side to move; flip to White's view.
    const blackToMove = this.currentFen.split(' ')[1] === 'b';
    const sign = blackToMove ? -1 : 1;
    const ev: Evaluation = { fen: this.currentFen, depth, pv };
    if (mateMatch) ev.mate = sign * Number(mateMatch[1]);
    else if (cpMatch) ev.cp = sign * Number(cpMatch[1]);
    else return;
    this.listener?.(ev);
  }

  private go(fen: string) {
    this.currentFen = fen;
    this.searching = true;
    this.send('ucinewgame');
    this.send(`position fen ${fen}`);
    this.send(`go depth ${ENGINE_DEPTH}`);
  }

  /** Start analyzing a position. Any earlier analyzis is stopped. */
  async analyze(fen: string, listener: Listener) {
    this.listener = listener;
    await this.start();
    if (this.searching) {
      this.pendingFen = fen;
      this.send('stop');
    } else {
      this.go(fen);
    }
  }

  stop() {
    this.listener = null;
    this.pendingFen = null;
    if (this.searching) this.send('stop');
  }
}

/** One shared engine for the whole app. */
export const engine = new Engine();

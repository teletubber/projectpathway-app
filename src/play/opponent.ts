// Stockfish as an opponent: asks the engine about a position and picks a move
// for the wanted strength (see strength.ts).
import { Chess } from 'chess.js';
import { bookMoves } from './book';
import { LIMITER_FROM, limiterElo, moveChances, pickWeighted, worth, type Candidate, type Score } from './strength';

/** The engine: something that takes UCI commands and answers in lines. */
export interface Port {
  send: (command: string) => void;
  /** Sets who hears the engine's lines. */
  listen: (onLine: (line: string) => void) => void;
}

const LOOK_DEPTH = 8;
const LIMITED_MS = 400;
/** How often the computer plays a named opening move while there is one. */
const BOOK_CHANCE = 0.85;
const BOOK_PLIES = 16;

const key = (fen: string) => fen.split(' ').slice(0, 4).join(' ');

/** Sends commands and collects the lines up to one that starts with `end`. */
function talk(port: Port, commands: string[], end: string): Promise<string[]> {
  return new Promise((resolve) => {
    const lines: string[] = [];
    port.listen((line) => {
      lines.push(line);
      if (line.startsWith(end)) resolve(lines);
    });
    commands.forEach(port.send);
  });
}

/** Every legal move with Stockfish's scores at depth 1 and at the last depth. */
export async function scoreMoves(port: Port, position: string): Promise<Candidate[]> {
  const lines = await talk(
    port,
    ['setoption name UCI_LimitStrength value false', 'setoption name MultiPV value 256', position, `go depth ${LOOK_DEPTH}`],
    'bestmove',
  );
  const found = new Map<string, Candidate>();
  for (const line of lines) {
    const score = / score (cp|mate) (-?\d+)/.exec(line);
    const uci = / pv (\S+)/.exec(line)?.[1];
    if (!score || !uci || /(upper|lower)bound/.test(line)) continue;
    const s: Score = { [score[1]]: Number(score[2]) };
    const known = found.get(uci);
    if (known) known.deep = s;
    else found.set(uci, { uci, glance: s, deep: s });
  }
  return [...found.values()];
}

/**
 * The computer's move, in UCI notation.
 * `played` is the whole game so far in standard notation, `level` a Lichess rating.
 */
export async function chooseMove(port: Port, played: string[], level: number, random: () => number = Math.random): Promise<string> {
  const chess = new Chess();
  const seen = new Set([key(chess.fen())]);
  const uciMoves: string[] = [];
  for (const san of played) {
    const m = chess.move(san);
    uciMoves.push(m.from + m.to + (m.promotion ?? ''));
    seen.add(key(m.after));
  }
  const legal = new Map(chess.moves({ verbose: true }).map((m) => [m.from + m.to + (m.promotion ?? ''), m]));
  const position = uciMoves.length ? `position startpos moves ${uciMoves.join(' ')}` : 'position startpos';
  const limited = level >= LIMITER_FROM;
  const book = played.length < BOOK_PLIES && random() < BOOK_CHANCE ? bookMoves(played) : new Map<string, number>();

  if (!limited || book.size) {
    const moves = (await scoreMoves(port, position)).filter((m) => legal.has(m.uci));
    if (book.size && moves.length) {
      // Dubious gambits are fine for a beginner, less so for a strong player.
      const allowed = level < 1500 ? 12 : 5;
      const best = Math.max(...moves.map((m) => worth(m.deep)));
      const named = moves.filter((m) => book.has(legal.get(m.uci)!.san) && best - worth(m.deep) <= allowed);
      if (named.length) return pickWeighted(named, named.map((m) => book.get(legal.get(m.uci)!.san)!), random()).uci;
    }
    if (!limited && moves.length) {
      const chances = moveChances(moves, level, (uci) => seen.has(key(legal.get(uci)!.after)));
      return pickWeighted(moves, chances, random()).uci;
    }
  }
  const lines = await talk(
    port,
    ['setoption name MultiPV value 1', 'setoption name UCI_LimitStrength value true', `setoption name UCI_Elo value ${limiterElo(level)}`, position, `go movetime ${LIMITED_MS}`],
    'bestmove',
  );
  const move = /^bestmove (\S+)/.exec(lines[lines.length - 1])?.[1];
  if (!move || !legal.has(move)) throw new Error(`Stockfish gave no move: ${lines[lines.length - 1]}`);
  return move;
}

/** An engine that says nothing for this long has crashed. */
const HANGING_MS = 20000;

/** One opponent in a background worker, for one game. */
export function createOpponent() {
  let worker: Worker | null = null;
  let ready: Promise<unknown> | null = null;
  let fail: (err: Error) => void = () => {};
  let onLine: (line: string) => void = () => {};
  const port: Port = { send: (c) => worker?.postMessage(c), listen: (l) => { onLine = l; } };

  function stop() {
    worker?.terminate();
    worker = null;
    ready = null;
  }
  return {
    async move(played: string[], level: number): Promise<string> {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const broken = new Promise<never>((_, reject) => {
        fail = reject;
        timer = setTimeout(() => reject(new Error('Stockfish did not answer')), HANGING_MS);
      });
      try {
        return await Promise.race([
          broken,
          (async () => {
            if (!worker) {
              worker = new Worker(new URL('engine/stockfish-19-lite-single.js', document.baseURI));
              worker.addEventListener('message', (e) => onLine(String(e.data)));
              worker.addEventListener('error', () => fail(new Error('Stockfish could not start')));
              ready = talk(port, ['uci', 'setoption name Hash value 16', 'isready'], 'readyok');
            }
            await ready;
            return chooseMove(port, played, level);
          })(),
        ]);
      } catch (err) {
        // The next try starts a fresh engine.
        stop();
        throw err;
      } finally {
        clearTimeout(timer);
      }
    },
    stop,
  };
}

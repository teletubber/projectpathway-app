import { useEffect, useState } from 'react';
import { Chess } from 'chess.js';
import { engine, type Evaluation } from './engine';

/** Evaluates `fen` with Stockfish and returns the latest result. */
export function useEvaluation(fen: string, enabled = true): Evaluation | null {
  const [ev, setEv] = useState<Evaluation | null>(null);

  useEffect(() => {
    if (!enabled) {
      engine.stop();
      return;
    }
    // Finished games don't need the engine.
    const game = new Chess(fen);
    if (game.isCheckmate()) {
      setEv({ fen, depth: 0, pv: [], result: game.turn() === 'w' ? 'black-wins' : 'white-wins' });
      return;
    }
    if (game.isDraw() || game.isStalemate()) {
      setEv({ fen, depth: 0, cp: 0, pv: [], result: 'draw' });
      return;
    }
    setEv((prev) => (prev?.fen === fen ? prev : null));
    engine.analyze(fen, (e) => {
      if (e.fen === fen) setEv(e);
    });
    return () => engine.stop();
  }, [fen, enabled]);

  return ev;
}

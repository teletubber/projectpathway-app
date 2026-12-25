import { useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { openGame, useAnalysis } from '../analysis/analysisStore';
import { SITE_NAME, type Side } from '../analysis/games';
import Board from '../board/Board';
import { START_FEN } from '../board/gameTree';
import { PlayedMoves } from '../board/MoveList';
import { useLookBack } from '../board/useLookBack';
import { isTyping } from '../coach/isTyping';
import { createOpponent } from './opponent';
import { addMove, getPlayGame, replay, resign, toGame, worthReviewing, type PlayGame } from './playStore';
import { toLichess } from './strength';

/** The computer answers no faster than this, so its moves can be followed. */
const THINK_MS = 900;
/** How long the finished review waits, so the last position can be seen. */
const TO_ANALYSIS_MS = 2000;

const other = (s: Side): Side => (s === 'white' ? 'black' : 'white');

function resultText(game: PlayGame): string {
  const r = game.result!;
  return `${r.winner === 'draw' ? 'A draw' : r.winner === game.side ? 'You won' : 'Stockfish won'} ${r.ending}`.trim();
}

/** One game against Stockfish. */
export default function PlayBoard({ game, onLeave, onAnalysis }: { game: PlayGame; onLeave: () => void; onAnalysis: () => void }) {
  const [orientation, setOrientation] = useState<Side>(game.side);
  const [asking, setAsking] = useState(false);
  const [broken, setBroken] = useState(false);
  const opponent = useRef<ReturnType<typeof createOpponent> | null>(null);

  const moves = useMemo(() => replay(game.moves)!.moves, [game.moves]);
  const ply = moves.length;
  const over = !!game.result;
  const fenNow = ply ? moves[ply - 1].fenAfter : START_FEN;
  const yourTurn = !over && (fenNow.split(' ')[1] === 'w' ? 'white' : 'black') === game.side;
  const thinking = !over && !yourTurn;

  const { shown, lookingBack, show } = useLookBack(ply);
  const last = shown > 0 ? moves[shown - 1] : undefined;

  useEffect(() => () => {
    opponent.current?.stop();
    opponent.current = null;
  }, []);

  // Stockfish's move.
  useEffect(() => {
    if (!thinking || broken) return;
    let here = true;
    const { id } = game;
    const wait = new Promise((r) => setTimeout(r, THINK_MS));
    opponent.current ??= createOpponent();
    opponent.current.move(game.moves, toLichess(game.elo, game.scale)).then(
      async (uci) => {
        await wait;
        if (!here) return;
        const san = new Chess(fenNow).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
        addMove(id, ply, san);
      },
    ).catch((err) => {
      if (!here) return;
      console.error('Playing against Stockfish:', err);
      setBroken(true);
    });
    return () => { here = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thinking, ply, broken]);

  // The end: Stockfish goes over the game right away, which also makes the puzzles.
  const review = over && worthReviewing(game);
  const sent = useRef(false);
  useEffect(() => {
    if (!review || sent.current) return;
    sent.current = true;
    const done = getPlayGame();
    if (done?.id === game.id) void openGame(toGame(done));
  }, [review, game.id]);
  const { open } = useAnalysis();
  const mine = open?.game.id === game.id ? open : null;
  const ready = review && !!mine?.review;
  const goThere = useRef(onAnalysis);
  goThere.current = onAnalysis;
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => goThere.current(), TO_ANALYSIS_MS);
    return () => clearTimeout(t);
  }, [ready]);

  const onMove = (from: string, to: string, promotion?: string) => {
    try {
      addMove(game.id, ply, new Chess(fenNow).move({ from, to, promotion }).san);
    } catch {
      // The board only offers legal moves.
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e)) return;
      if (e.key === 'f' || e.key === 'F') setOrientation(other);
      else if (e.key === 'ArrowLeft') show(Math.max(0, shown - 1));
      else if (e.key === 'ArrowRight') show(Math.min(ply, shown + 1));
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="boardview" data-play-ply={ply} data-play-over={over}>
      <div className="board-col">
        <Board
          fen={last ? last.fenAfter : START_FEN}
          orientation={orientation}
          lastMove={last ? [last.from, last.to] : undefined}
          onMove={yourTurn && !lookingBack ? onMove : undefined}
          premoveColor={lookingBack || over ? undefined : game.side}
        />
        <div className="controls">
          <button onClick={() => setOrientation(other)} title="Flip board (F)">⇅ Flip</button>
          {!over && !asking && <button onClick={() => setAsking(true)}>Resign</button>}
          {!over && <button onClick={onLeave} title="The game waits for you in the Practice tab">Leave for now</button>}
        </div>
      </div>
      <aside className="side">
        <div className="practice-head">
          <div className="practice-title">You vs Stockfish ({game.elo})</div>
          <div className="muted small">
            You play {game.side === 'white' ? 'White' : 'Black'}. Stockfish plays like someone rated {game.elo} on {SITE_NAME[game.scale]}.
          </div>
          {game.opening && <div className="muted small">Opening: {game.opening}</div>}
        </div>

        <PlayedMoves moves={moves} shown={shown} onShow={show} />
        {lookingBack && <button className="link look-back" onClick={() => show(ply)}>Back to the current position →</button>}

        {asking && !over && (
          <div className="prompt-card wrong">
            <div className="prompt-head">Resign this game?</div>
            <div className="prompt-actions">
              <button className="link" onClick={() => { setAsking(false); resign(game.id); }}>Yes, resign</button>
              <button className="link" onClick={() => setAsking(false)}>Keep playing</button>
            </div>
          </div>
        )}
        {broken && !over && (
          <div className="prompt-card wrong">
            <div className="prompt-head">Stockfish stopped answering</div>
            <div className="prompt-actions"><button className="link" onClick={() => setBroken(false)}>Try again</button></div>
          </div>
        )}
        {yourTurn && !asking && <div className="prompt-card"><div className="prompt-head">Your move</div></div>}
        {thinking && !broken && !asking && <div className="prompt-card waiting">Stockfish is thinking…</div>}

        {over && (
          <div className="move-card end-card">
            <div className="verdict">{resultText(game)}</div>
            {!review ? (
              <p>That was too short to analyze.</p>
            ) : mine?.error ? (
              <p className="chat-error">Stockfish had a problem with this game. You can try again in Analysis.</p>
            ) : (
              <>
                <p>{ready ? 'Your game is ready. Opening Analysis…' : 'Stockfish is going over your game. Analysis opens when it is done.'}</p>
                {mine && <div className="line-progress"><div className="line-progress-fill" style={{ width: `${(mine.done / mine.total) * 100}%` }} /></div>}
              </>
            )}
            <div className="end-actions">
              {review && <button className="primary" onClick={onAnalysis}>Go to Analysis now</button>}
              <button className="link" onClick={onLeave}>Play again</button>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}

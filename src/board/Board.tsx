import { useEffect, useRef } from 'react';
import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { Key } from 'chessground/types';
import type { DrawShape } from 'chessground/draw';
import 'chessground/assets/chessground.base.css';
import 'chessground/assets/chessground.brown.css';
import 'chessground/assets/chessground.cburnett.css';
import { Chess } from 'chess.js';
import { legalDests } from './gameTree';

/** An arrow (from → to) or, without `to`, a circled square. */
export interface Arrow {
  from: string;
  to?: string;
  color?: 'green' | 'red' | 'blue' | 'yellow';
}

export interface BoardProps {
  fen: string;
  orientation: 'white' | 'black';
  lastMove?: [string, string];
  /** Arrows and circles, e.g. to illustrate a plan. */
  arrows?: Arrow[];
  /** Squares to tint, e.g. { e4: 'green', d5: 'red' }. */
  highlights?: Record<string, 'green' | 'red' | 'blue' | 'yellow'>;
  /** Called when the user drags or clicks a legal move. Omit to make the board read-only. */
  onMove?: (from: string, to: string, promotion?: string) => void;
  /** Change this number to force the board back to `fen` (e.g. after a wrong move). */
  resetKey?: number;
  /**
   * The player's side, to allow pre-moves: while the other side is to move,
   * the player can queue their next move, played as soon as it's their turn.
   */
  premoveColor?: 'white' | 'black';
}

function needsPromotion(fen: string, from: string, to: string): boolean {
  const rows = fen.split(' ')[0].split('/');
  const file = from.charCodeAt(0) - 97;
  const rank = Number(from[1]);
  let col = 0;
  for (const ch of rows[8 - rank]) {
    if (/\d/.test(ch)) col += Number(ch);
    else {
      if (col === file) return (ch === 'P' && to[1] === '8') || (ch === 'p' && to[1] === '1');
      col += 1;
    }
  }
  return false;
}

export default function Board({ fen, orientation, lastMove, arrows, highlights, onMove, resetKey, premoveColor }: BoardProps) {
  const el = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;

  useEffect(() => {
    api.current = Chessground(el.current!, {
      coordinates: true,
      animation: { enabled: true, duration: 180 },
      highlight: { lastMove: true, check: true },
      draggable: { showGhost: true },
      drawable: { enabled: true, visible: true },
    });
    return () => api.current?.destroy();
  }, []);

  // Compare arrows/highlights/lastMove by value: callers often pass fresh
  // arrays on every render, and re-setting the board between the two clicks
  // of a click-click move would cancel the selected piece.
  const arrowsKey = JSON.stringify(arrows ?? []);
  const highlightsKey = JSON.stringify(highlights ?? {});
  const lastMoveKey = lastMove ? lastMove.join('') : '';
  const canMove = !!onMove;

  useEffect(() => {
    const turn = fen.split(' ')[1] === 'w' ? 'white' : 'black';
    const shapes: DrawShape[] = (arrows ?? []).map((a) => ({
      orig: a.from as Key,
      dest: a.to as Key | undefined,
      brush: a.color ?? 'green',
    }));
    const custom = new Map<Key, string>();
    for (const [sq, color] of Object.entries(highlights ?? {})) custom.set(sq as Key, `pp-hl-${color}`);

    const events = {
      after: (from: Key, to: Key) => {
        const promo = needsPromotion(fen, from, to) ? 'q' : undefined;
        onMoveRef.current?.(from, to, promo);
      },
    };
    const premoving = !canMove && !!premoveColor && turn !== premoveColor;
    api.current?.set({
      fen,
      orientation,
      turnColor: turn,
      lastMove: lastMove as Key[] | undefined,
      check: new Chess(fen).inCheck(),
      highlight: { lastMove: true, check: true, custom },
      movable: canMove
        ? {
            free: false,
            color: turn,
            dests: legalDests(fen) as Map<Key, Key[]>,
            showDests: true,
            events,
          }
        : premoving
          ? { free: false, color: premoveColor, dests: new Map(), events }
          : { color: undefined, dests: new Map() },
      premovable: { enabled: premoving || (canMove && !!premoveColor), showDests: true },
      drawable: { autoShapes: shapes },
    });
    // A queued pre-move is played as soon as it's the player's turn.
    if (canMove && premoveColor) api.current?.playPremove();
    else if (!premoving) api.current?.cancelPremove();
      // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fen, orientation, lastMoveKey, arrowsKey, highlightsKey, canMove, resetKey, premoveColor]);

  return <div ref={el} className="cg-wrap-outer" />;
}

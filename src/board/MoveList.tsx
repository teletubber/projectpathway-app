import { useEffect, useRef } from 'react';
import { START_FEN, type Cursor, type Line, type PlayedMove } from './gameTree';

interface Props {
  line: Line;
  cursor: Cursor;
  onJump: (cursor: Cursor) => void;
  /** Marks shown after main-line moves (e.g. "??"), by ply (1 = the first move). */
  marks?: Record<number, { text: string; kind: string }>;
}

function moveNumberFor(startFen: string, plyIndex: number): { num: number; white: boolean } {
  const [, turn, , , , full] = startFen.split(' ');
  const startPly = (Number(full) - 1) * 2 + (turn === 'b' ? 1 : 0);
  const abs = startPly + plyIndex;
  return { num: Math.floor(abs / 2) + 1, white: abs % 2 === 0 };
}

function Moves({
  moves, offset, startFen, active, onClick, marks,
}: {
  moves: PlayedMove[];
  offset: number;
  startFen: string;
  active: number | null;
  onClick: (ply: number) => void;
  marks?: Props['marks'];
}) {
  return (
    <>
      {moves.map((m, i) => {
        const ply = offset + i;
        const { num, white } = moveNumberFor(startFen, ply);
        const showNum = white || i === 0;
        return (
          <span key={ply} className="move-wrap">
            {showNum && <span className="move-num">{num}.{white ? '' : '..'}</span>}
            <button
              className={`move${active === ply + 1 ? ' active' : ''}`}
              onClick={() => onClick(ply + 1)}
            >
              {m.san}{marks?.[ply + 1] && <span className={`mark ${marks[ply + 1].kind}`}>{marks[ply + 1].text}</span>}
            </button>
          </span>
        );
      })}
    </>
  );
}

/** The moves of a course line played so far, for the screens where the player follows the line. */
export function PlayedMoves({ moves, startFen = START_FEN, shown, onShow }: {
  moves: PlayedMove[];
  /** The position before the first move. */
  startFen?: string;
  /** How many moves in the position on the board is. */
  shown: number;
  onShow: (ply: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  // Keep the newest move in view.
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [moves.length]);
  return (
    <div className="movelist played-moves" ref={box} aria-label="Moves so far">
      {moves.length === 0 && <span className="muted small">The moves appear here as they're played.</span>}
      <Moves moves={moves} offset={0} startFen={startFen} active={shown} onClick={onShow} />
    </div>
  );
}

export default function MoveList({ line, cursor, onJump, marks }: Props) {
  const ex = line.exploration;
  const mainBefore = ex ? line.main.slice(0, ex.fromPly) : line.main;
  const mainAfter = ex ? line.main.slice(ex.fromPly) : [];
  const box = useRef<HTMLDivElement>(null);
  // Keep the move on the board in view when a long list scrolls.
  useEffect(() => {
    const list = box.current;
    const move = list?.querySelector<HTMLElement>('.move.active');
    if (!list) return;
    if (!move) {
      list.scrollTop = 0;
      return;
    }
    const at = move.getBoundingClientRect();
    const seen = list.getBoundingClientRect();
    if (at.top < seen.top) list.scrollTop -= seen.top - at.top + 8;
    else if (at.bottom > seen.bottom) list.scrollTop += at.bottom - seen.bottom + 8;
  }, [cursor]);

  return (
    <div className="movelist" ref={box}>
      {line.main.length === 0 && !ex && <p className="muted">Play a move on the board.</p>}
      <Moves
        moves={mainBefore}
        marks={marks}
        offset={0}
        startFen={line.startFen}
        active={cursor.inExploration ? null : cursor.ply}
        onClick={(ply) => onJump({ inExploration: false, ply })}
      />
      {ex && (
        <div className="exploration">
          <span className="exploration-label">Your moves</span>
          <Moves
            moves={ex.moves}
            offset={ex.fromPly}
            startFen={line.startFen}
            active={cursor.inExploration ? cursor.ply : null}
            onClick={(ply) => onJump({ inExploration: true, ply })}
          />
        </div>
      )}
      {mainAfter.length > 0 && (
        <Moves
          moves={mainAfter}
          marks={marks}
          offset={ex!.fromPly}
          startFen={line.startFen}
          active={cursor.inExploration ? null : cursor.ply}
          onClick={(ply) => onJump({ inExploration: false, ply })}
        />
      )}
    </div>
  );
}

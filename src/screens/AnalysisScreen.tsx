import { useMemo } from 'react';
import { closeGame, openGame, setMode, useAnalysis } from '../analysis/analysisStore';
import GameReview from '../analysis/GameReview';
import MyGames from '../analysis/MyGames';
import BoardView from '../board/BoardView';
import { lineFromSan } from '../board/gameTree';
import PositionName from '../components/PositionName';
import type { Course } from '../courses/types';

/** The Analysis tab: a free board, and reviews of the player's own games. */
export default function AnalysisScreen({ onOpenCourse, onPuzzles }: {
  onOpenCourse: (course: Course, lineId: string) => void;
  /** Practice your own mistakes in the Puzzles tab. */
  onPuzzles: () => void;
}) {
  const { mode, open } = useAnalysis();
  const line = useMemo(() => lineFromSan([]), []);

  if (mode === 'games' && open?.review) {
    return <GameReview key={open.game.id} review={open.review} onBack={closeGame} onOpenCourse={onOpenCourse} onPuzzles={onPuzzles} />;
  }
  return (
    <div className="screen">
      <div className="screen-head">
        <h2>Analysis</h2>
        <div className="segmented">
          <button className={mode === 'board' ? 'on' : ''} aria-pressed={mode === 'board'} onClick={() => setMode('board')}>Free board</button>
          <button className={mode === 'games' ? 'on' : ''} aria-pressed={mode === 'games'} onClick={() => setMode('games')}>My games</button>
        </div>
        <span className="muted small">{mode === 'board' ? 'Play any moves for both sides.' : 'Pick a game to see what went right and wrong.'}</span>
      </div>
      {mode === 'board' && (
        <BoardView
          coachChat="board"
          initialLine={line}
          mainLineLabel="the start"
          sideExtra={({ history }) => (
            <div className="explore-panel">
              <PositionName history={history} />
            </div>
          )}
        />
      )}
      {mode === 'games' && !open && <MyGames />}
      {mode === 'games' && open && (
        <div className="analyzing">
          <h3>{open.game.white.name} vs {open.game.black.name}</h3>
          {open.error ? (
            <>
              <p className="chat-error">Stockfish had a problem with this game.</p>
              <button className="primary" onClick={() => void openGame(open.game)}>Try again</button>
            </>
          ) : (
            <>
              <p>Stockfish is checking every move ({open.done} of {open.total}).</p>
              <div className="line-progress"><div className="line-progress-fill" style={{ width: `${(open.done / open.total) * 100}%` }} /></div>
            </>
          )}
          <button className="link" onClick={closeGame}>← My games</button>
        </div>
      )}
    </div>
  );
}

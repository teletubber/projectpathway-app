import { Fragment, useCallback, useMemo, useState, type ReactNode } from 'react';
import BoardView from '../board/BoardView';
import type { Cursor } from '../board/gameTree';
import type { Course } from '../courses/types';
import { useAllCourses } from '../custom/customCourses';
import { lastNamedOpening } from '../library/openings';
import { useProgress } from '../practice/progress';
import { isDueMistake } from '../puzzles/mistakes';
import { usePuzzleProgress } from '../puzzles/puzzleStore';
import EvalGraph from './EvalGraph';
import { moveLabel } from './explain';
import { outcome, SITE_NAME, type Side } from './games';
import { findDeparture, type Departure } from './openingKnowledge';
import { JUDGMENT_NAME, MARKS, standing, type Lesson, type Review, type ReviewedMove } from './review';

/** Shows **bold** parts. */
export function Rich({ text }: { text: string }) {
  return <>{text.split(/\*\*([^*]+)\*\*/).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : <Fragment key={i}>{part}</Fragment>))}</>;
}

const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

function OpeningPart({ review, departure, onJump, onOpenCourse }: {
  review: Review;
  departure: Departure | null;
  onJump: (ply: number) => void;
  onOpenCourse: (course: Course, lineId: string) => void;
}) {
  const named = lastNamedOpening(review.history)?.opening;
  const jump = (ply: number) => <button className="link inline" onClick={() => onJump(ply + 1)}>{moveLabel(ply, review.moves[ply].san)}</button>;
  let body: ReactNode = <p>None of your courses for {review.game.me === 'white' ? 'White' : 'Black'} start this way.</p>;
  if (departure) {
    const { who, ply, course, line, courseMove, studied } = departure;
    const move = review.moves[ply];
    const reply = review.moves[ply + 1];
    body = (
      <>
        {who === 'you' && (
          <>
            <p>
              You left your courses with {jump(ply)}. The course plays <strong>{moveLabel(ply, courseMove!.san)}</strong>
              {move.loss < 3 ? ', but your move was fine too.' : move.loss < 8 ? ', which is a bit better.' : ', and here it made a real difference.'}
            </p>
            {courseMove!.text && <p className="course-quote">{courseMove!.text}</p>}
          </>
        )}
        {who === 'opponent' && (
          <p>
            You knew the way until your opponent played {jump(ply)}, which isn't in this line.
            {reply && (reply.loss < 3 ? <> Your answer {jump(ply + 1)} was good.</> : reply.loss < 8 ? <> Your answer {jump(ply + 1)} was playable.</> : <> Your answer {jump(ply + 1)} was a problem; see the move for a better one.</>)}
          </p>
        )}
        {who === 'line-ended' && <p>You followed a course line to its end, through {jump(ply - 1)}. From there you were on your own.</p>}
        {!studied && <p className="muted small">You haven't practiced this course yet.</p>}
        <button className="primary" onClick={() => onOpenCourse(course, line.id)}>Study this line</button>
        <p className="muted small">{course.title}: {line.title}</p>
      </>
    );
  }
  return (
    <section>
      <h3>Opening</h3>
      {named && <p className="report-opening">{named.name} <span className="eco">{named.eco}</span></p>}
      {body}
    </section>
  );
}

function Lessons({ title, list, review, onJump }: { title: string; list: Lesson[]; review: Review; onJump: (ply: number) => void }) {
  if (!list.length) return null;
  return (
    <section>
      <h3>{title}</h3>
      {list.map((l) => (
        <div key={l.title} className="lesson">
          <div className="lesson-title">{l.title}</div>
          <p>{l.text}</p>
          {l.examples.length > 0 && (
            <div className="chips">
              {l.examples.slice(0, 4).filter((p) => review.moves[p]).map((p) => (
                <button key={p} className="chip" onClick={() => onJump(p + 1)}>{moveLabel(p, review.moves[p].san)}</button>
              ))}
            </div>
          )}
        </div>
      ))}
    </section>
  );
}

function Report({ review, departure, ply, onJump, onOpenCourse, onPuzzles }: {
  review: Review;
  departure: Departure | null;
  ply: number | null;
  onJump: (ply: number) => void;
  onOpenCourse: (course: Course, lineId: string) => void;
  onPuzzles: () => void;
}) {
  const puzzles = usePuzzleProgress().mistakes.filter((m) => m.game.id === review.game.id && isDueMistake(m)).length;
  const { game, accuracy, counts } = review;
  const foe: Side = game.me === 'white' ? 'black' : 'white';
  const row = (label: string, mine: ReactNode, theirs: ReactNode) => (
    <tr><th scope="row">{label}</th><td>{mine}</td><td>{theirs}</td></tr>
  );
  return (
    <div className="report">
      <section>
        <h3>How the game went</h3>
        <p>{review.story}</p>
        <table className="score-table">
          <thead><tr><td /><th scope="col">You</th><th scope="col">Opponent</th></tr></thead>
          <tbody>
            {row('Accuracy', accuracy[game.me] === undefined ? '–' : `${accuracy[game.me]}%`, accuracy[foe] === undefined ? '–' : `${accuracy[foe]}%`)}
            {row('Blunders', counts[game.me].blunder, counts[foe].blunder)}
            {row('Mistakes', counts[game.me].mistake, counts[foe].mistake)}
            {row('Inaccuracies', counts[game.me].inaccuracy, counts[foe].inaccuracy)}
          </tbody>
        </table>
        <p className="muted small">
          Your accuracy by phase: {review.phases.filter((p) => p.moves > 0).map((p) => `${p.name.toLowerCase()} ${p.accuracy}%`).join(', ')}.
          {game.site === 'chesscom' && ' Chess.com counts accuracy its own way, so its number will differ.'}
        </p>
      </section>
      <Lessons title="What to work on" list={review.lessons} review={review} onJump={onJump} />
      {puzzles > 0 && (
        <section>
          <h3>Practice your mistakes</h3>
          <p>{puzzles === 1 ? 'One position from this game is now a puzzle' : `${puzzles} positions from this game are now puzzles`}. Can you find the better move?</p>
          <button className="primary" onClick={onPuzzles}>Practice my mistakes</button>
        </section>
      )}
      <OpeningPart review={review} departure={departure} onJump={onJump} onOpenCourse={onOpenCourse} />
      {review.moments.length > 0 && (
        <section>
          <h3>Key moments</h3>
          <div className="moments">
            {review.moments.map((p) => {
              const m = review.moves[p];
              return (
                <button key={p} className={`moment${ply === p + 1 ? ' active' : ''}`} onClick={() => onJump(p + 1)}>
                  <span className={`mark ${m.judgment}`}>{MARKS[m.judgment]}</span>
                  <span>{moveLabel(p, m.san)} <span className="muted small">{m.mine ? 'you' : 'opponent'}</span></span>
                  <span className="muted small">{standing(m.before)} → {standing(m.after)}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}
      <Lessons title="What went well" list={review.strengths} review={review} onJump={onJump} />
    </div>
  );
}

function MoveFeedback({ m, onBetter }: { m: ReviewedMove; onBetter: () => void }) {
  const who = m.mine ? 'You' : 'Your opponent';
  const e = m.explanation;
  return (
    <div className={`move-card feedback ${m.judgment}`}>
      <div className="move-card-head">
        <span className="move-card-move">{moveLabel(m.ply, m.san)}</span>
        <span className={`judgment ${m.judgment}`}>{MARKS[m.judgment] ?? '✓'} {JUDGMENT_NAME[m.judgment]}</span>
      </div>
      {e ? (
        <>
          <p><Rich text={e.problem} /></p>
          <p><Rich text={e.better} /></p>
          <p className="muted small">
            {standing(m.before) === standing(m.after)
              ? `${who} ${m.mine ? 'were' : 'was'} already ${standing(m.before)}, and ${m.before > 50 ? 'still' : 'things got worse'}${m.before > 50 ? ` ${m.mine ? 'are' : 'is'}, by less.` : '.'}`
              : `${who} went from ${standing(m.before)} to ${standing(m.after)}.`}
            {m.spent !== undefined && m.mine && ` Played in ${Math.round(m.spent)} second${Math.round(m.spent) === 1 ? '' : 's'}.`}
          </p>
          {m.best && <button className="link" onClick={onBetter}>Show {m.best.san} on the board</button>}
        </>
      ) : (
        <>
          <p>{m.point ? `${capital(m.point)}.` : m.judgment === 'best' ? "Stockfish's choice too, or just as good." : 'A solid move that keeps the position about the same.'}</p>
          {m.judgment === 'good' && m.best && <p className="muted small">Stockfish slightly prefers {m.best.san}.</p>}
        </>
      )}
    </div>
  );
}

export default function GameReview({ review, onBack, onOpenCourse, onPuzzles }: {
  review: Review;
  onBack: () => void;
  onOpenCourse: (course: Course, lineId: string) => void;
  onPuzzles: () => void;
}) {
  const { game } = review;
  const courses = useAllCourses();
  const progress = useProgress();
  const departure = useMemo(
    () => findDeparture(review.history, game.moves, game.me, courses, (c) => !!progress.courses[c.id], lastNamedOpening(review.history)?.opening.name),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [review],
  );
  const [jumpTo, setJumpTo] = useState<{ ply: number } | null>(null);
  const [cursor, setCursor] = useState<Cursor>({ inExploration: false, ply: 0 });
  /** The move (from 0) whose better alternative is on the board. */
  const [better, setBetter] = useState<number | null>(null);
  const onCursor = useCallback((c: Cursor) => {
    setCursor(c);
    setBetter((b) => (b !== null && !c.inExploration && c.ply === b ? b : null));
  }, []);
  const jump = useCallback((ply: number) => {
    setBetter(null);
    setJumpTo({ ply });
  }, []);
  const showBetter = (ply: number) => {
    setJumpTo({ ply });
    setBetter(ply);
  };
  const marks = useMemo(
    () => Object.fromEntries(review.moves.filter((m) => MARKS[m.judgment]).map((m) => [m.ply + 1, { text: MARKS[m.judgment]!, kind: m.judgment }])),
    [review],
  );
  const ply = cursor.inExploration ? null : cursor.ply;
  const result = outcome(game);
  const player = (side: Side) => `${game[side].name}${game[side].rating ? ` (${game[side].rating})` : ''}`;

  return (
    <div className="screen">
      <div className="screen-head">
        <button className="link" onClick={onBack}>← My games</button>
        <div>
          <h2>
            {player('white')} <span className="muted">vs</span> {player('black')}{' '}
            {result && <span className={`result ${result}`}>{capital(result)}</span>}
          </h2>
          <div className="muted head-moves">
            {[game.date && new Date(game.date).toLocaleDateString(undefined, { dateStyle: 'medium' }), game.speed && capital(game.speed), game.clock].filter(Boolean).join(' · ')}
          </div>
        </div>
        <span className="spacer" />
        {game.url && (game.site === 'lichess' || game.site === 'chesscom') && (
          <button onClick={() => void window.pathway?.games?.open(game.url!)}>View on {SITE_NAME[game.site]}</button>
        )}
      </div>
      <div className="review">
        <Report review={review} departure={departure} ply={ply} onJump={jump} onOpenCourse={onOpenCourse} onPuzzles={onPuzzles} />
        <BoardView
          coachChat={`game/${game.id}`}
          coachInfo={() => ({ side: game.me })}
          initialLine={review.line}
          initialOrientation={game.me}
          mainLineLabel="the game"
          marks={marks}
          jumpTo={jumpTo}
          onCursor={onCursor}
          annotationsFor={(c) => {
            if (better !== null && c.ply === better) {
              const b = review.moves[better].best;
              return b ? { arrows: [{ from: b.from, to: b.to, color: 'green' }] } : {};
            }
            const m = review.moves[c.ply - 1];
            if (!m?.explanation) return {};
            const { reply } = m.explanation;
            return {
              arrows: reply ? [{ ...reply, color: 'red' }] : [],
              highlights: { [review.line.main[m.ply].to]: m.judgment === 'inaccuracy' ? 'yellow' : 'red' },
            };
          }}
          sideExtra={({ cursor: c }) => {
            const m = c.inExploration ? undefined : review.moves[c.ply - 1];
            return (
              <>
                <EvalGraph review={review} ply={c.inExploration ? null : c.ply} onJump={jump} />
                {better !== null && !c.inExploration && c.ply === better ? (
                  <div className="move-card feedback">
                    <div className="move-card-head">Before {moveLabel(better, review.moves[better].san)}</div>
                    <p><Rich text={review.moves[better].explanation!.better} /></p>
                    <p className="muted small">Play the green move, or any other, to see what happens.</p>
                    <button className="link" onClick={() => jump(better + 1)}>Back to {moveLabel(better, review.moves[better].san)}</button>
                  </div>
                ) : m ? (
                  <MoveFeedback m={m} onBetter={() => showBetter(m.ply)} />
                ) : !c.inExploration && (
                  <div className="move-card">Step through the game with the arrow keys, or pick a key moment. Every move gets a comment here.</div>
                )}
              </>
            );
          }}
        />
      </div>
    </div>
  );
}

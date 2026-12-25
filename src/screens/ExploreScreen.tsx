import { useMemo } from 'react';
import BoardView from '../board/BoardView';
import { lineFromSan } from '../board/gameTree';
import { formatMoves, type TreeNode } from '../library/openings';
import PositionName from '../components/PositionName';
import { coursesFor, coverageFor, linkedLine } from '../courses/registry';
import type { Course } from '../courses/types';

interface Props {
  node: TreeNode;
  onBack: () => void;
  onOpen: (node: TreeNode) => void;
  onOpenCourse: (course: Course, lineId?: string) => void;
}

export default function ExploreScreen({ node, onBack, onOpen, onOpenCourse }: Props) {
  const op = node.main;
  const line = useMemo(() => lineFromSan(op.moves), [op]);
  const otherOrders = node.entries.slice(1);
  const own = coursesFor(node.fullName);
  const fens = (node.entries.length ? node.entries : [node.main]).map((e) => e.fen);
  const covered = own.length ? [] : coverageFor(node.fullName, fens);
  // One course for each side: "Course for White". Several for a side: say which is which.
  const side = (c: Course) => (c.side === 'white' ? 'White' : 'Black');
  const buttonText = (c: Course) =>
    own.length === 1 ? 'Open the course' : own.some((o) => o !== c && o.side === c.side) ? `${side(c)}: ${c.title.replace(/ \(as (White|Black)\)$/, '')}` : `Course for ${side(c)}`;

  return (
    <div className="screen">
      <div className="screen-head">
        <button className="link" onClick={onBack}>← Library</button>
        <div>
          <h2>
            {node.fullName} {op.eco && <span className="eco big">{op.eco}</span>}
          </h2>
          <div className="muted head-moves">
            {node.isGroup ? 'Main line of the openings in this group: ' : ''}
            {formatMoves(op.moves)}
          </div>
        </div>
        <span className="spacer" />
        {own.length > 0 && (
          <div className="covered-by">
            {own.map((c) => (
              <button
                key={c.id}
                className="primary"
                title={c.title}
                onClick={() => onOpenCourse(c, c.opening === node.fullName ? undefined : linkedLine(c, fens))}
              >
                {buttonText(c)}
              </button>
            ))}
          </div>
        )}
        {covered.length > 0 && (
          <div className="covered-by">
            <span className="muted small">Taught in:</span>
            {covered.map(({ course, line, elsewhere }) => (
              <button key={course.id} className="primary" onClick={() => onOpenCourse(course, line.id)} title={`Opens the line "${line.title}"`}>
                {elsewhere ? course.title : `Course for ${course.side === 'white' ? 'White' : 'Black'}`}: {line.title}
              </button>
            ))}
          </div>
        )}
        {own.length === 0 && covered.length === 0 && <span className="badge">Course coming</span>}
      </div>
      <BoardView
        coachChat={`explore/${node.id}`}
        initialLine={line}
        initialPly={op.moves.length}
        mainLineLabel={node.label}
        sideExtra={({ history }) => {
          return (
            <div className="explore-panel">
              <PositionName history={history} />
              {node.children.length > 0 && (
                <details open>
                  <summary>Named variations ({node.children.length})</summary>
                  <div className="continuations">
                    {node.children.map((c) => (
                      <button key={c.id} className="cont" onClick={() => onOpen(c)}>
                        <span>{c.label}</span>
                        <span className="muted">{formatMoves(c.main.moves).split(' ').slice(-2).join(' ')}</span>
                      </button>
                    ))}
                  </div>
                </details>
              )}
              {otherOrders.length > 0 && (
                <details>
                  <summary>Also reached by ({otherOrders.length})</summary>
                  {otherOrders.map((e) => (
                    <div key={e.moves.join(' ')} className="muted small">{e.eco} · {formatMoves(e.moves)}</div>
                  ))}
                </details>
              )}
              <p className="muted small">
                Master move statistics aren't shown: the Lichess opening explorer now needs a Lichess account.
              </p>
            </div>
          );
        }}
      />
    </div>
  );
}

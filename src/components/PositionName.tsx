import { lastNamedOpening } from '../library/openings';

/** Shows which named opening the current position belongs to. */
export default function PositionName({ history }: { history: string[] }) {
  const found = lastNamedOpening(history);
  return (
    <div className="position-name">
      {!found ? (
        <span className="muted">No named opening yet</span>
      ) : (
        <>
          <span className="muted">{found.isCurrent ? 'This position: ' : 'Last named position: '}</span>
          {found.opening.name} <span className="eco">{found.opening.eco}</span>
        </>
      )}
    </div>
  );
}

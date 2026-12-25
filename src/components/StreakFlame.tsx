import { streakOf, useProgress } from '../practice/progress';

/** The practice streak in the top bar: a flame, lit once you've practiced today. */
export default function StreakFlame() {
  const s = streakOf(useProgress());
  const lit = s.count > 0 && s.today;
  const title = lit
    ? `${s.count}-day practice streak. You've practiced today!`
    : s.count > 0
      ? `${s.count}-day practice streak. Practice today to keep it going.`
      : 'No practice streak yet. Play a course line or practice today to start one.';
  return (
    <span className={`streak${lit ? ' lit' : ''}`} title={title} aria-label={title}>
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
        <path
          className="flame-outer"
          d="M12 2c.6 3.2-1 5.3-2.6 7.2C7.8 11.1 6 13 6 15.8 6 19.2 8.7 22 12 22s6-2.8 6-6.2c0-2.4-1.1-4.3-2.3-5.6-.3 1.3-1 2.4-2.1 3 .4-3.4-.4-7.7-1.6-11.2z"
        />
        <path
          className="flame-inner"
          d="M12 13.5c-.1 1.4-.9 2.2-1.6 3-.5.6-.9 1.2-.9 2.1 0 1.4 1.1 2.4 2.5 2.4s2.5-1 2.5-2.4c0-1.8-1.1-3.4-2.5-5.1z"
        />
      </svg>
      <span className="streak-count">{s.count}</span>
    </span>
  );
}

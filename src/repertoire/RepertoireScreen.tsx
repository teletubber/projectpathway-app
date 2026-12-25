import { useMemo, useState } from 'react';
import { loadGames, useAnalysis, useSavedReviews } from '../analysis/analysisStore';
import type { Game } from '../analysis/games';
import MiniBoard from '../board/MiniBoard';
import { LINKED_COURSES } from '../courses/linked';
import type { Course, CourseLine } from '../courses/types';
import { playLine } from '../courses/validate';
import { useAllCourses } from '../custom/customCourses';
import { formatMoves, nodeByName, openingAt } from '../library/openings';
import { isMasteredLine, lineRecord, practicable, today, useProgress } from '../practice/progress';
import { hasWork, type SessionItem } from '../practice/session';
import { openSettings } from '../settings/openSettings';
import { useSettings } from '../settings/settings';
import { Crown } from '../trainer/Feedback';
import type { Odds } from './odds';
import { choicesOf, gapsOf, isLearnedLine, planItems, planStats, rankLines, SIZE_STEP, slotOf, SLOTS, type Slot } from './plan';
import { addOpening, choose, removeOpening, resize, setOnly, usePlans, useRepertoire, type OpeningPlan } from './store';
import { STARTERS, suggestFromGames, type FromGames } from './suggest';

interface Props {
  onBack: () => void;
  onOpenLine: (course: Course, lineId: string) => void;
  onPractice: (lines: SessionItem[], everything: boolean) => void;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const percent = (share: number) => (share < 0.01 ? 'under 1%' : `about ${Math.round(share * 100)}%`);

/** The library entries of a course's opening, when the course's side is the one that chooses it. */
const GENERAL = /^((King's|Queen's) Pawn (Game|Opening)|King's Knight Opening)$/;
function stems(course: Course) {
  const linked = Object.keys(LINKED_COURSES).filter((name) => LINKED_COURSES[name].includes(course.id));
  return [course.opening, ...linked].flatMap((name) => {
    const node = GENERAL.test(name) ? undefined : nodeByName(name);
    if (!node || node.side !== course.side) return [];
    return (node.entries.length ? node.entries : [node.main]).map((e) => ({ fen: e.fen, plies: e.moves.length }));
  });
}

const PAGES = 3;

/** The openings the player already plays, from reviewed games and the lists of their accounts. */
function useFromGames(courses: Course[]) {
  const { accounts } = useSettings();
  const { lists } = useAnalysis();
  const reviews = useSavedReviews();
  const [checked, setChecked] = useState(false);
  const connected = (['lichess', 'chesscom'] as const).filter((site) => accounts[site]);
  const found = useMemo(() => {
    const games = new Map<string, Game>();
    for (const g of [...reviews.map((r) => r.game), ...Object.values(lists).flatMap((l) => l.games)]) games.set(g.id, g);
    return suggestFromGames([...games.values()], courses, stems);
  }, [reviews, lists, courses]);
  const check = async () => {
    for (const site of connected) for (let page = 0; page < PAGES; page++) await loadGames(site, accounts[site]!, page > 0);
    setChecked(true);
  };
  const states = connected.map((site) => lists[site]);
  return { found, check, checked, connected: connected.length > 0, loading: states.some((l) => l?.loading), error: states.find((l) => l?.error)?.error };
}

function Suggestion({ course, why }: { course: Course; why: string }) {
  const fen = nodeByName(course.opening)?.main.fen ?? playLine(course.lines.find(practicable)!)[0].fenAfter;
  return (
    <div className="practice-row">
      <MiniBoard fen={fen} size={56} />
      <div className="practice-row-main">
        <div className="practice-row-title">{course.title}</div>
        <div className="small muted">{why}</div>
      </div>
      <button onClick={() => addOpening(course.id)}>Add</button>
    </div>
  );
}

function OpeningPicker({ slot, courses, mine }: { slot: Slot; courses: Course[]; mine: FromGames[] }) {
  const [query, setQuery] = useState('');
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  // Openings our side chooses first, then the biggest.
  const list = useMemo(() => {
    const ours = (c: Course) => (nodeByName(c.opening)?.side ?? c.side) === c.side;
    return courses
      .filter((c) => slotOf(c) === slot)
      .map((c) => ({ c, ours: ours(c), n: c.lines.filter(practicable).length }))
      .sort((a, b) => Number(b.ours) - Number(a.ours) || b.n - a.n);
  }, [courses, slot]);
  const starters = STARTERS[slot].filter((s) => !mine.some((m) => m.course.id === s.courseId));
  const hits = list.filter(({ c }) => words.every((w) => `${c.title} ${c.opening}`.toLowerCase().includes(w)));
  return (
    <div className="opening-picker">
      {words.length === 0 && (
        <>
          {mine.map((m) => (
            <Suggestion key={m.course.id} course={m.course} why={`You already play this: ${plural(m.games, 'game')}, ${m.won} won.`} />
          ))}
          {starters.map(({ courseId, why }) => {
            const course = list.find(({ c }) => c.id === courseId)?.c;
            return course && <Suggestion key={courseId} course={course} why={why} />;
          })}
        </>
      )}
      <input type="search" placeholder="Search every opening in the Library" value={query} onChange={(e) => setQuery(e.target.value)} />
      {words.length > 0 &&
        (hits.length ? (
          hits.slice(0, 20).map(({ c, ours, n }) => (
            <Suggestion key={c.id} course={c} why={ours ? plural(n, 'line') : `${plural(n, 'line')}, for when ${c.side === 'white' ? 'Black' : 'White'} chooses this`} />
          ))
        ) : (
          <p className="muted small">No opening with that name fits here.</p>
        ))}
    </div>
  );
}

const optionName = (after: string, line: CourseLine) => openingAt(after)?.name ?? line.title;

function OpeningCard({ opening, slot, odds, onOpenLine, onPractice }: { opening: OpeningPlan; slot: (typeof SLOTS)[number]; odds: Odds } & Omit<Props, 'onBack'>) {
  const { course, pick, plan } = opening;
  const [open, setOpen] = useState(false);
  const progress = useProgress();
  const stats = planStats(progress, plan);
  const items = planItems([plan]);
  const work = items.some((i) => hasWork(i, progress, today()));
  const total = useMemo(() => rankLines(course, pick, odds).length, [course, pick, odds]);
  const choices = useMemo(() => (open ? choicesOf(course, pick, odds) : []), [open, course, pick, odds]);
  return (
    <div className="opening-card">
      <div className="practice-row">
        <div className="practice-row-main">
          <div className="practice-row-title">{course.title}</div>
          <div className="small">{stats.learned} of {plural(stats.lines, 'line')} learned · {stats.mastered} mastered</div>
        </div>
        {stats.next && <button className="primary" onClick={() => onOpenLine(course, stats.next!.line.id)}>Study next line</button>}
        <button onClick={() => onPractice(items, !work)}>{work ? 'Practice' : 'Practice anyway'}</button>
      </div>
      <div className="line-progress plan-bar" title={`${Math.round(stats.share * 100)}% of the Perfects needed to master these lines`}>
        <div className="line-progress-fill" style={{ width: `${stats.share * 100}%` }} />
      </div>
      <div className="plan-foot">
        <button className="link inline small" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide lines' : 'Show lines and choices'}</button>
        <button className="link inline small" title="Your progress in its lines is kept" onClick={() => removeOpening(course.id)}>Remove</button>
      </div>
      {open && (
        <>
          {choices.length > 0 && (
            <div className="plan-choices">
              {choices.map((c) => (
                <label key={c.at} className="plan-choice">
                  <span>After {formatMoves(c.before)}, I play</span>
                  <select value={c.chosen} onChange={(e) => choose(course.id, c.at, e.target.value)}>
                    {c.options.map((o) => (
                      <option key={o.san} value={o.san}>{o.san} ({optionName(o.after, o.line)})</option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          )}
          <ol className="plan-lines">
            {plan.map((l) => {
              const mastered = isMasteredLine(lineRecord(progress, course.id, l.line.id));
              return (
                <li key={l.line.id}>
                  <button className="plan-line" onClick={() => onOpenLine(course, l.line.id)}>
                    <span className="plan-line-title">
                      {l.line.title} {mastered ? <Crown kind="shiny" size={15} /> : isLearnedLine(progress, course, l.line) && <span className="solved-text">✓ learned</span>}
                    </span>
                    <span className="muted small">{l.chance === undefined ? 'Start here' : `${percent(l.chance)} of ${slot.games}`}</span>
                  </button>
                </li>
              );
            })}
          </ol>
          <div className="plan-foot">
            {plan.length < total && (
              <button className="link inline small" onClick={() => resize(course.id, plan.length + SIZE_STEP)}>Add {Math.min(SIZE_STEP, total - plan.length)} rarer lines</button>
            )}
            {plan.length > SIZE_STEP && (
              <button className="link inline small" onClick={() => resize(course.id, plan.length - SIZE_STEP)}>Show fewer lines</button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/** Pick the openings you play, and study the lines you will meet most. */
export default function RepertoireScreen({ onBack, onOpenLine, onPractice }: Props) {
  const courses = useAllCourses();
  const plans = usePlans();
  const progress = useProgress();
  const { only } = useRepertoire();
  const games = useFromGames(courses);
  const [adding, setAdding] = useState<Slot | null>(null);

  if (!plans) return <div className="screen practice-picker"><p className="muted">Loading…</p></div>;
  const { openings, odds } = plans;
  const items = planItems(openings.map((o) => o.plan));
  const work = items.some((i) => hasWork(i, progress, today()));
  const next = planStats(progress, items).next;

  return (
    <div className="screen practice-picker">
      <button className="link dojo-back" onClick={onBack}>← Practice</button>
      <h2>My Repertoire</h2>
      <p className="muted">
        The openings you choose to play. Each gets a short study plan, with the replies you'll meet most often first,
        counted in Lichess games between players rated 800 to 1200.
      </p>

      {openings.length > 0 && (
        <div className="practice-row all-row">
          <div className="practice-row-main">
            <div className="practice-row-title">{next ? `Next: ${next.line.title}` : 'Every line mastered!'}</div>
            {next && <div className="small muted">{next.course.title}</div>}
            <label className="toggle-row small">
              <input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} />
              My Repertoire only (what Practice asks)
            </label>
          </div>
          {next && <button className="primary big" onClick={() => onOpenLine(next.course, next.line.id)}>Study it</button>}
          <button onClick={() => onPractice(items, !work)}>{work ? 'Practice all' : 'Practice anyway'}</button>
        </div>
      )}

      {SLOTS.map((slot) => {
        const mine = openings.filter((o) => slotOf(o.course) === slot.id);
        const free = courses.filter((c) => !mine.some((o) => o.course.id === c.id));
        const picking = !mine.length || adding === slot.id;
        return (
          <section key={slot.id} className="repertoire-slot">
            <h3>{slot.title}</h3>
            {mine.map((o) => (
              <OpeningCard key={o.course.id} opening={o} slot={slot} odds={odds} onOpenLine={onOpenLine} onPractice={onPractice} />
            ))}
            {gapsOf(mine, free, odds, STARTERS[slot.id].map((s) => s.courseId)).slice(0, 2).map((g) => (
              <div key={g.course.id} className="practice-row repertoire-gap">
                <div className="practice-row-main">
                  <div>Not covered yet: <strong>{formatMoves(g.moves)}</strong></div>
                  <div className="small muted">Comes up in {percent(g.chance)} of {slot.games}.</div>
                </div>
                <button onClick={() => addOpening(g.course.id)}>Add {g.course.title}</button>
              </div>
            ))}
            {mine.length > 0 && (
              <button className="link inline small" onClick={() => setAdding(picking ? null : slot.id)}>{picking ? 'Close' : '+ Add another opening'}</button>
            )}
            {picking && <OpeningPicker slot={slot.id} courses={free} mine={games.found[slot.id].filter((m) => free.includes(m.course))} />}
          </section>
        );
      })}

      <p className="small muted">
        {games.connected ? (
          <>
            <button className="link inline" disabled={games.loading} onClick={games.check}>
              {games.loading ? 'Looking at your games…' : 'Suggest openings from my recent games'}
            </button>
            {games.error && ' Some games could not be loaded. Try again in a moment.'}
            {games.checked && !games.loading && !games.error && ' Done. Openings you play often are marked "You already play this".'}
          </>
        ) : (
          <>Add your Lichess or Chess.com username in <button className="link inline" onClick={openSettings}>Settings</button> to get suggestions from your own games.</>
        )}
      </p>
    </div>
  );
}

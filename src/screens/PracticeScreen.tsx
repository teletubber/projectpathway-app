import { useState } from 'react';
import SectionTabs from '../components/SectionTabs';
import { courseNote, sectionOf, type Section } from '../courses/sections';
import DojoScreen from '../dojo/DojoScreen';
import { useAllCourses } from '../custom/customCourses';
import type { Course } from '../courses/types';
import PlayScreen from '../play/PlayScreen';
import PracticeSession from '../practice/PracticeSession';
import { courseStats, countKeys, courseKeys, lineKeys, today, useProgress, type CourseStats } from '../practice/progress';
import { buildSession, sessionFrom, type SessionItem } from '../practice/session';
import { planItems } from '../repertoire/plan';
import RepertoireScreen from '../repertoire/RepertoireScreen';
import { setOnly, usePlans, useRepertoire } from '../repertoire/store';

interface Props {
  /** Start straight away with this course (from the course screen); "all" for every course. */
  start?: { courseId: string | 'all'; at: number };
  /** Open My Repertoire straight away (coming back from one of its lines). */
  repertoire?: boolean;
  onOpenLine: (course: Course, lineId: string) => void;
  /** Opens the Analysis tab (after a game against Stockfish). */
  onAnalysis: () => void;
}

function lastStudiedText(day: string) {
  if (day === today()) return 'today';
  return new Date(day + 'T12:00').toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
}

/** "3 of 9 lines learned · 85% right · last studied today" */
export function StatsLine({ s }: { s: CourseStats }) {
  return (
    <span className="stats-line">
      <span>{s.linesLearned} of {s.lines} lines learned</span>
      {s.accuracy !== undefined && <span>{Math.round(s.accuracy * 100)}% right</span>}
      {s.lastStudied && <span>last studied {lastStudiedText(s.lastStudied)}</span>}
    </span>
  );
}

/** How many positions are waiting to be practiced right now. */
export function ToPracticeText({ due, fresh }: { due: number; fresh: number }) {
  const n = due + fresh;
  if (!n) return <span className="muted">All practiced for now</span>;
  return <strong>{n} position{n === 1 ? '' : 's'} to practice</strong>;
}

export default function PracticeScreen({ start, repertoire, onOpenLine, onAnalysis }: Props) {
  const progress = useProgress();
  const courses = useAllCourses();
  const day = today();
  const [session, setSession] = useState<{ items: SessionItem[]; everything: boolean; key: number } | null>(() =>
    start ? sessionFor(start.courseId, false) : null,
  );

  const [section, setSection] = useState<Section>('opening');
  const [dojo, setDojo] = useState(false);
  const [inRepertoire, setInRepertoire] = useState(!!repertoire);
  const plans = usePlans();
  const { only: wantsOnly, picks } = useRepertoire();
  // Only once there is something in it, so Practice is never empty.
  const mine = planItems((plans?.openings ?? []).map((o) => o.plan));
  const only = wantsOnly && (!plans || mine.length > 0) && picks.length > 0;

  const beginLines = (lines: SessionItem[], everything: boolean) => {
    const items = sessionFrom(lines, progress, day, everything);
    if (items.length) setSession({ items, everything, key: Date.now() });
  };
  const [play, setPlay] = useState(false);

  function sessionFor(courseId: string | 'all', everything: boolean) {
    const chosen = courseId === 'all' ? courses : courses.filter((c) => c.id === courseId);
    const items = buildSession(chosen, progress, day, everything);
    return items.length ? { items, everything, key: Date.now() } : null;
  }

  if (session) {
    return (
      <div className="screen practice-screen">
        <PracticeSession key={session.key} items={session.items} everything={session.everything} onFinish={() => setSession(null)} />
      </div>
    );
  }

  if (dojo) return <DojoScreen onBack={() => setDojo(false)} />;

  if (play) return <PlayScreen onBack={() => setPlay(false)} onAnalysis={onAnalysis} />;

  if (inRepertoire) {
    return <RepertoireScreen onBack={() => setInRepertoire(false)} onOpenLine={onOpenLine} onPractice={beginLines} />;
  }

  const allKeys = only ? [...new Set(mine.flatMap((i) => lineKeys(i.course, i.line)))] : courses.flatMap(courseKeys);
  const all = countKeys(progress, allKeys, day);
  const begin = (courseId: string | 'all', everything: boolean) => setSession(sessionFor(courseId, everything));

  const row = (c: Course) => {
    const s = courseStats(progress, c, day);
    const work = s.due + s.fresh > 0;
    return (
      <div key={c.id} className="practice-row">
        <div className="practice-row-main">
          <div className="practice-row-title">
            {c.title} <span className="muted">· {courseNote(c)}</span>
          </div>
          <div className="small">
            {s.started ? (
              <StatsLine s={s} />
            ) : (
              <span className="muted">Not started yet: {s.lines} lines, {s.positions} positions to learn</span>
            )}
          </div>
          <div className="small">
            <ToPracticeText due={s.due} fresh={s.fresh} />
          </div>
        </div>
        {work ? (
          <button className="primary" onClick={() => begin(c.id, false)}>{s.started ? 'Practice' : 'Start learning'}</button>
        ) : (
          <button onClick={() => begin(c.id, true)} title="Go through every line of the course again">Practice anyway</button>
        )}
      </div>
    );
  };

  return (
    <div className="screen practice-picker">
      <h2>Practice</h2>
      <p className="muted">
        The app plays your opponent; you find the course moves. Positions you get right come back less and less
        often; ones you miss come back soon. Practice every day to grow your streak.
      </p>
      <div className="practice-row all-row">
        <div className="practice-row-main">
          <div className="practice-row-title">{only ? 'The lines in My Repertoire' : 'All courses'}</div>
          <div className="small">{only && !plans ? <span className="muted">Loading…</span> : <ToPracticeText due={all.due} fresh={all.fresh} />}</div>
          {picks.length > 0 && (
            <label className="toggle-row small">
              <input type="checkbox" checked={wantsOnly} onChange={(e) => setOnly(e.target.checked)} />
              My Repertoire only
            </label>
          )}
        </div>
        {all.due + all.fresh > 0 ? (
          <button className="primary big" disabled={only && !plans} onClick={() => (only ? beginLines(mine, false) : begin('all', false))}>Start practice</button>
        ) : (
          <button disabled={only && !plans} onClick={() => (only ? beginLines(mine, true) : begin('all', true))}>Practice anyway</button>
        )}
      </div>
      <div className="practice-row repertoire-row">
        <span className="dojo-row-icon" aria-hidden="true">📖</span>
        <div className="practice-row-main">
          <div className="practice-row-title">My Repertoire</div>
          <div className="small muted">
            {picks.length
              ? (plans?.openings ?? []).map((o) => o.course.title).join(' · ')
              : 'Pick the openings you want to play and get a short study plan for each.'}
          </div>
        </div>
        <button className="primary big" onClick={() => setInRepertoire(true)}>{picks.length ? 'Open' : 'Choose openings'}</button>
      </div>
      <div className="practice-row dojo-row">
        <span className="dojo-row-icon" aria-hidden="true">🥋</span>
        <div className="practice-row-main">
          <div className="practice-row-title">The Dojo</div>
          <div className="small muted">Test yourself on the lines you've mastered: no hints, and no telling which opening is coming.</div>
        </div>
        <button className="primary big" onClick={() => setDojo(true)}>Enter The Dojo</button>
      </div>
      <div className="practice-row play-row">
        <span className="dojo-row-icon" aria-hidden="true">🤖</span>
        <div className="practice-row-main">
          <div className="practice-row-title">Play Stockfish</div>
          <div className="small muted">Choose an opening and play a whole game from it, against a Stockfish at your level or any other.</div>
        </div>
        <button className="primary big" onClick={() => setPlay(true)}>Play a game</button>
      </div>
      <div className="practice-courses-head">
        <h3>Courses</h3>
        <SectionTabs value={section} onChange={setSection} />
      </div>
      {courses.filter((c) => sectionOf(c) === section).map(row)}
    </div>
  );
}

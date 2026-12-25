import { useMemo, useState } from 'react';
import BoardView from '../board/BoardView';
import type { Line } from '../board/gameTree';
import type { Course, CourseLine, Verdict } from '../courses/types';
import { courseNote } from '../courses/sections';
import { lineStart, moveLabel, resolveLine, type ResolvedMove } from '../courses/validate';
import { courseInfo } from '../coach/courseInfo';
import LineTrainer from '../trainer/LineTrainer';
import { courseStats, crownOf, isMasteredLine, lineRecord, masteryLines, useProgress } from '../practice/progress';
import { useSettings } from '../settings/settings';
import { Crown } from '../trainer/Feedback';
import { StatsLine, ToPracticeText } from './PracticeScreen';

interface Props {
  course: Course;
  /** Open this line straight away instead of the overview. */
  initialLine?: string;
  onBack: () => void;
  /** Where "back" goes, e.g. "Library". */
  backLabel?: string;
  /** Leave out when the course's opening isn't in the library (custom courses). */
  onExplore?: () => void;
  /** For custom courses: open it in the Course Creator. */
  onEdit?: () => void;
  onPractice: () => void;
}

const VERDICT_LABEL: Record<Verdict, string> = {
  'good-for-us': 'Good for us',
  equal: 'About equal',
  playable: 'Risky, but playable at club level',
  'bad-for-us': 'Bad for us: avoid this',
};

function lineGroup(l: CourseLine, course: Course): string {
  if (l.group) return l.group;
  if (course.section && l.kind !== 'trap') return l.kind === 'main' ? 'Main lesson' : 'More lessons';
  if (l.kind === 'main') return 'Main line';
  if (l.kind === 'variation') return 'Common replies';
  return l.trapFor === 'us' ? 'Traps you can set' : 'Traps to avoid';
}

function Overview({ course, onStart, onPractice }: { course: Course; onStart: (id: string) => void; onPractice: () => void }) {
  const stats = courseStats(useProgress(), course);
  return (
    <div className="course-overview">
      <div className="course-progress">
        <div>
          <div className="filter-label">Your progress</div>
          <div className="small">{stats.started ? <StatsLine s={stats} /> : <span className="muted">Not practiced yet</span>}</div>
          <div className="small"><ToPracticeText due={stats.due} fresh={stats.fresh} /></div>
        </div>
        <button className="primary" onClick={onPractice}>Practice this course</button>
      </div>
      {course.overview.summary && (
        <>
          <h3>{course.section ? 'What this course teaches' : `What is the ${course.title} about?`}</h3>
          <p>{course.overview.summary}</p>
        </>
      )}
      {course.overview.suits && (
        <>
          <h3>Who it suits</h3>
          <p>{course.overview.suits}</p>
        </>
      )}
      {course.overview.keyIdeas.length > 0 && (
        <>
          <h3>Key ideas</h3>
          <ol>
            {course.overview.keyIdeas.map((k) => (
              <li key={k}>{k}</li>
            ))}
          </ol>
        </>
      )}
      {course.lines.length > 0 && (
        <button className="primary big" onClick={() => onStart(course.lines[0].id)}>
          {course.section ? 'Start the first lesson →' : 'Start the main line →'}
        </button>
      )}
    </div>
  );
}

function MoveCard({
  line, moves, ply, inExploration, side,
}: {
  line: CourseLine;
  moves: ResolvedMove[];
  ply: number;
  inExploration: boolean;
  side: 'white' | 'black';
}) {
  if (inExploration) {
    return (
      <div className="move-card exploring">
        <p>You're off the course line, trying your own moves. Watch the evaluation bar to see how your ideas hold up.</p>
      </div>
    );
  }
  const atEnd = ply === moves.length;
  const m = ply > 0 ? moves[ply - 1] : null;
  return (
    <div className="move-card">
      {!m ? (
        <>
          <div className="move-card-head">{line.title}</div>
          <p>{line.intro ?? 'Press → (or the ▶ button) to play the first move.'}</p>
          <p className="muted small">You play {side === 'white' ? 'White' : 'Black'}.</p>
        </>
      ) : (
        <>
          <div className="move-card-head">
            <span className="move-card-move">{moveLabel(ply - 1, m.san, lineStart(line))}</span>
            <span className={`who ${m.ours ? 'ours' : 'theirs'}`}>{m.ours ? 'Our move' : 'Their move'}</span>
            {m.mistake && <span className="who mistake">The mistake</span>}
          </div>
          <p>{m.text}</p>
        </>
      )}
      {atEnd && (
        <div className="plans">
          <div className="verdict">{VERDICT_LABEL[line.verdict]}</div>
          <div className="plan">
            <strong>Our plan:</strong> {line.plans.us}
          </div>
          <div className="plan">
            <strong>Their plan:</strong> {line.plans.them}
          </div>
        </div>
      )}
    </div>
  );
}

function ExploreLine({ course, line }: { course: Course; line: CourseLine }) {
  const moves = useMemo(() => resolveLine(course, line), [course, line]);
  const boardLine: Line = useMemo(
    () => ({
      startFen: lineStart(line),
      main: moves.map((m) => ({ san: m.san, from: m.from, to: m.to, fenAfter: m.fenAfter })),
      exploration: null,
    }),
    [moves, line],
  );
  return (
    <BoardView
      initialLine={boardLine}
      initialOrientation={course.side}
      mainLineLabel="the course line"
      coachChat={`${course.id}/${line.id}`}
      coachInfo={(c) => courseInfo(course, line, moves, c.inExploration ? 0 : c.ply)}
      annotationsFor={(c) => {
        const m = c.ply > 0 ? moves[c.ply - 1] : undefined;
        return m ? { arrows: m.arrows, highlights: m.highlights } : {};
      }}
      sideExtra={({ cursor }) => (
        <MoveCard line={line} moves={moves} ply={cursor.ply} inExploration={cursor.inExploration} side={course.side} />
      )}
    />
  );
}

function LineView({ course, line }: { course: Course; line: CourseLine }) {
  const [mode, setMode] = useState<'play' | 'explore'>('play');
  return (
    <div className="line-view">
      <div className="mode-switch segmented">
        <button className={mode === 'play' ? 'on' : ''} onClick={() => setMode('play')}>
          {line.kind === 'trap' && line.trapFor === 'them' ? 'Watch the trap' : 'Play the line'}
        </button>
        <button className={mode === 'explore' ? 'on' : ''} onClick={() => setMode('explore')}>
          Explore freely
        </button>
      </div>
      {mode === 'play' ? <LineTrainer course={course} line={line} /> : <ExploreLine course={course} line={line} />}
    </div>
  );
}

export default function CourseScreen({ course, initialLine, onBack, backLabel = 'Library', onExplore, onEdit, onPractice }: Props) {
  const [selected, setSelected] = useState<string>(initialLine ?? 'overview');
  const progress = useProgress();
  const crown = crownOf(progress, course, useSettings().dustyCrowns);
  const masteredCount = masteryLines(course).filter((l) => isMasteredLine(lineRecord(progress, course.id, l.id))).length;
  const line = course.lines.find((l) => l.id === selected);
  const groups = useMemo(() => {
    const g = new Map<string, CourseLine[]>();
    for (const l of course.lines) g.set(lineGroup(l, course), [...(g.get(lineGroup(l, course)) ?? []), l]);
    return [...g.entries()];
  }, [course]);

  return (
    <div className="screen course-screen">
      <div className="screen-head">
        <button className="link" onClick={onBack}>← {backLabel}</button>
        <h2>
          {course.title} <span className="muted">· {course.section ? `${course.section} course` : `course ${courseNote(course)}`}</span>
        </h2>
        {crown !== 'none' && <Crown kind={crown} size={24} />}
        {course.status === 'draft' && <span className="badge draft">Draft</span>}
        <span className="muted small" title="A line is mastered after 10 Perfects">
          👑 {masteredCount} of {masteryLines(course).length} lines mastered
        </span>
        <span className="spacer" />
        {onEdit && <button onClick={onEdit}>✎ Edit this course</button>}
        {onExplore && <button className="link" onClick={onExplore}>Explore all variations →</button>}
      </div>
      <div className="course-body">
        <nav className="course-nav">
          <button className={`course-nav-item${selected === 'overview' ? ' active' : ''}`} onClick={() => setSelected('overview')}>
            Overview
          </button>
          {groups.map(([group, lines]) => (
            <div key={group}>
              <div className="course-nav-group">{group}</div>
              {lines.map((l) => (
                <button
                  key={l.id}
                  className={`course-nav-item${selected === l.id ? ' active' : ''}`}
                  onClick={() => setSelected(l.id)}
                >
                  {l.title}
                  {isMasteredLine(lineRecord(progress, course.id, l.id)) && <> <Crown size={14} /></>}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="course-main">
          {line ? <LineView key={line.id} course={course} line={line} /> : <Overview course={course} onStart={setSelected} onPractice={onPractice} />}
        </div>
      </div>
    </div>
  );
}

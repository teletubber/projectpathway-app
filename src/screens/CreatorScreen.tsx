// The Course Creator: the player makes their own courses. Everything is
// saved as they type (to custom-courses.json), in the same format as our
// built-in courses, so the course and practice screens work the same way.
import { useEffect, useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import Board from '../board/Board';
import { START_FEN } from '../board/gameTree';
import type { Course, CourseLine, CourseMove, Verdict } from '../courses/types';
import {
  deleteCustomCourse, newCourse, newLine, saveCustomCourse, studyable, useCustomCourses,
} from '../custom/customCourses';

interface Props {
  initialCourseId?: string;
  onOpenCourse: (course: Course) => void;
}

const VERDICTS: { value: Verdict; label: string }[] = [
  { value: 'good-for-us', label: 'Good for us' },
  { value: 'equal', label: 'About equal' },
  { value: 'playable', label: 'Risky, but playable' },
  { value: 'bad-for-us', label: 'Bad for us: avoid this' },
];

type LineType = 'main' | 'variation' | 'trap-us' | 'trap-them';
const LINE_TYPES: { value: LineType; label: string }[] = [
  { value: 'variation', label: 'Variation' },
  { value: 'trap-us', label: 'Trap you can set' },
  { value: 'trap-them', label: 'Trap to avoid' },
];
const typeOf = (l: CourseLine): LineType =>
  l.kind === 'trap' ? (l.trapFor === 'them' ? 'trap-them' : 'trap-us') : l.kind;
const withType = (l: CourseLine, t: LineType): CourseLine => {
  const { trapFor: _drop, ...rest } = l;
  if (t === 'trap-us') return { ...rest, kind: 'trap', trapFor: 'us' };
  if (t === 'trap-them') return { ...rest, kind: 'trap', trapFor: 'them' };
  return { ...rest, kind: t };
};

const moveLabel = (i: number, san: string) => `${Math.floor(i / 2) + 1}${i % 2 ? '...' : '.'} ${san}`;

function lineGroup(l: CourseLine): string {
  if (l.group?.trim()) return l.group.trim();
  if (l.kind === 'main') return 'Main line';
  if (l.kind === 'variation') return 'Variations';
  return l.trapFor === 'them' ? 'Traps to avoid' : 'Traps you can set';
}

/** The positions of a line: fens[0] is the start, fens[i] is after move i. */
function positions(line: CourseLine) {
  const chess = new Chess();
  const fens = [START_FEN];
  const played: { from: string; to: string }[] = [];
  for (const m of line.moves) {
    try {
      const mv = chess.move(m.san);
      fens.push(chess.fen());
      played.push({ from: mv.from, to: mv.to });
    } catch {
      break;
    }
  }
  return { fens, played };
}

// ---------------------------------------------------------------------------

export default function CreatorScreen({ initialCourseId, onOpenCourse }: Props) {
  const list = useCustomCourses();
  const [courseId, setCourseId] = useState<string | undefined>(initialCourseId);
  const course = list.find((c) => c.id === courseId);

  const create = () => {
    const c = newCourse();
    saveCustomCourse(c);
    setCourseId(c.id);
  };

  if (!course) {
    return (
      <div className="screen practice-picker creator-start">
        <h2>Course Creator</h2>
        <p className="muted">
          Make your own opening course. Give it a name, play its moves on the board, and write what each move is for.
          Add variations and sub-variations, and traps. Your courses appear in the Library under “Custom Courses”, and
          you can practice them like any other course.
        </p>
        <button className="primary big" onClick={create}>+ Make a new course</button>
        {list.length > 0 && (
          <>
            <h3>Or carry on with one of yours</h3>
            {list.map((c) => (
              <div key={c.id} className="practice-row">
                <div className="practice-row-main">
                  <div className="practice-row-title">
                    {c.title || 'Untitled course'} <span className="muted">· for {c.side === 'white' ? 'White' : 'Black'}</span>
                  </div>
                  <div className="small muted">{c.lines.length} line{c.lines.length === 1 ? '' : 's'}</div>
                </div>
                <button className="primary" onClick={() => setCourseId(c.id)}>✎ Edit</button>
              </div>
            ))}
          </>
        )}
      </div>
    );
  }
  return <CourseEditor key={course.id} course={course} onClose={() => setCourseId(undefined)} onOpenCourse={onOpenCourse} />;
}

// ---------------------------------------------------------------------------

function CourseEditor({ course, onClose, onOpenCourse }: { course: Course; onClose: () => void; onOpenCourse: (c: Course) => void }) {
  const [selected, setSelected] = useState<string>('details');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const line = course.lines.find((l) => l.id === selected);

  const save = (change: Partial<Course>) => saveCustomCourse({ ...course, ...change });
  const saveLine = (l: CourseLine) => save({ lines: course.lines.map((x) => (x.id === l.id ? l : x)) });

  const addLine = (moves: CourseMove[] = [], group?: string, title?: string) => {
    const first = course.lines.length === 0;
    const l = newLine(first ? 'main' : 'variation', title ?? (first ? 'Main line' : `Line ${course.lines.length + 1}`), moves);
    if (group) l.group = group;
    save({ lines: [...course.lines, l] });
    setSelected(l.id);
    return l;
  };

  const deleteLine = (id: string) => {
    const rest = course.lines.filter((l) => l.id !== id);
    // The first line is always the main line.
    if (rest.length && rest[0].kind !== 'main') rest[0] = withType(rest[0], 'main');
    save({ lines: rest });
    setSelected('details');
  };

  const groups = useMemo(() => {
    const g = new Map<string, CourseLine[]>();
    for (const l of course.lines) g.set(lineGroup(l), [...(g.get(lineGroup(l)) ?? []), l]);
    return [...g.entries()];
  }, [course]);

  const ready = studyable(course);

  return (
    <div className="screen course-screen creator">
      <div className="screen-head">
        <button className="link" onClick={onClose}>← All my courses</button>
        <h2>
          {course.title.trim() || 'Untitled course'}{' '}
          <span className="muted">· course for {course.side === 'white' ? 'White' : 'Black'}</span>
        </h2>
        <span className="saved muted small">Saved automatically</span>
        <span className="spacer" />
        {confirmDelete ? (
          <span className="confirm">
            Delete this course for good?
            <button className="danger" onClick={() => { deleteCustomCourse(course.id); onClose(); }}>Yes, delete it</button>
            <button onClick={() => setConfirmDelete(false)}>No, keep it</button>
          </span>
        ) : (
          <button onClick={() => setConfirmDelete(true)}>Delete course</button>
        )}
        <button
          className="primary"
          disabled={ready.lines.length === 0}
          title={ready.lines.length ? 'Study and practice this course' : 'Add some moves first'}
          onClick={() => onOpenCourse(ready)}
        >
          Open course →
        </button>
      </div>
      <div className="course-body">
        <nav className="course-nav">
          <button className={`course-nav-item${selected === 'details' ? ' active' : ''}`} onClick={() => setSelected('details')}>
            Name and overview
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
                  {l.title.trim() || 'Untitled line'} <span className="muted small">({l.moves.length})</span>
                </button>
              ))}
            </div>
          ))}
          <button className="course-nav-add" onClick={() => addLine()}>+ New line</button>
        </nav>
        <div className="course-main">
          {line ? (
            <LineEditor
              key={line.id}
              course={course}
              line={line}
              onChange={saveLine}
              onDelete={() => deleteLine(line.id)}
              onBranch={(moves, title) => addLine(moves, line.group, title)}
            />
          ) : (
            <DetailsEditor course={course} onChange={save} />
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function DetailsEditor({ course, onChange }: { course: Course; onChange: (c: Partial<Course>) => void }) {
  // Key ideas are typed one per line; keep the raw text so blank lines can be typed.
  const [ideas, setIdeas] = useState(course.overview.keyIdeas.join('\n'));
  const overview = (o: Partial<Course['overview']>) => onChange({ overview: { ...course.overview, ...o } });
  return (
    <div className="creator-form">
      <label className="field">
        <span className="field-label">Course name</span>
        <input value={course.title} onChange={(e) => onChange({ title: e.target.value })} placeholder="e.g. My London System" autoFocus={course.title === 'My new course'} />
      </label>
      <div className="field">
        <span className="field-label">Which side the course teaches</span>
        <div className="segmented">
          <button className={course.side === 'white' ? 'on' : ''} onClick={() => onChange({ side: 'white' })}>White</button>
          <button className={course.side === 'black' ? 'on' : ''} onClick={() => onChange({ side: 'black' })}>Black</button>
        </div>
        <span className="muted small">In practice, you play this side and the app plays the other.</span>
      </div>
      <label className="field">
        <span className="field-label">What is the opening about?</span>
        <textarea rows={3} value={course.overview.summary} onChange={(e) => overview({ summary: e.target.value })} placeholder="What this opening tries to do, in plain words." />
      </label>
      <label className="field">
        <span className="field-label">Who it suits</span>
        <textarea rows={2} value={course.overview.suits} onChange={(e) => overview({ suits: e.target.value })} placeholder="e.g. Players who like quiet, solid positions." />
      </label>
      <label className="field">
        <span className="field-label">Key ideas (one per line)</span>
        <textarea
          rows={4}
          value={ideas}
          onChange={(e) => {
            setIdeas(e.target.value);
            overview({ keyIdeas: e.target.value.split('\n').map((s) => s.trim()).filter(Boolean) });
          }}
          placeholder={'Develop the knights before the bishops.\nCastle early.'}
        />
      </label>
      <p className="muted small">
        Next: pick the main line on the left and play its moves on the board. Use “+ New line” for other replies,
        or “Branch from here” inside a line to start a sub-variation.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------

function LineEditor({
  course, line, onChange, onDelete, onBranch,
}: {
  course: Course;
  line: CourseLine;
  onChange: (l: CourseLine) => void;
  onDelete: () => void;
  onBranch: (moves: CourseMove[], title: string) => CourseLine;
}) {
  const { fens, played } = useMemo(() => positions(line), [line]);
  const [ply, setPly] = useState(line.moves.length);
  const [orientation, setOrientation] = useState<'white' | 'black'>(course.side);
  const [note, setNote] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const isFirst = course.lines[0]?.id === line.id;
  const at = Math.min(ply, played.length);
  const fen = fens[at];
  const ourTurn = (i: number) => (i % 2 === 0) === (course.side === 'white');

  // Explanations written in another line for the same move (shared starts like 1.e4).
  const inherited = useMemo(() => {
    const out: { text?: string; hint?: string }[] = [];
    line.moves.forEach((m, i) => {
      for (const other of course.lines) {
        if (other.id === line.id) continue;
        const o = other.moves[i];
        if (!o || o.san !== m.san || other.moves.slice(0, i).some((x, j) => x.san !== line.moves[j].san)) continue;
        out[i] = { text: out[i]?.text ?? (o.text || undefined), hint: out[i]?.hint ?? (o.hint || undefined) };
      }
    });
    return out;
  }, [course, line]);

  const setMove = (i: number, change: Partial<CourseMove>) => {
    const moves = line.moves.map((m, j) => {
      if (j !== i) return m;
      const next: CourseMove = { ...m, ...change };
      // Leave empty fields out, so the move can share text from another line.
      if (!next.text) delete next.text;
      if (!next.hint) delete next.hint;
      if (!next.mistake) delete next.mistake;
      return next;
    });
    onChange({ ...line, moves });
  };

  const onMove = (from: string, to: string, promotion?: string) => {
    let san: string;
    try {
      san = new Chess(fen).move({ from, to, promotion }).san;
    } catch {
      return;
    }
    setNote('');
    if (at < line.moves.length) {
      if (line.moves[at].san === san) {
        setPly(at + 1);
        return;
      }
      // The line already goes on differently: start a sub-variation instead of losing moves.
      const moves = [...line.moves.slice(0, at).map((m) => ({ san: m.san })), { san }];
      onBranch(moves, `${line.title.trim() || 'Line'}: ${moveLabel(at, san)}`);
      return;
    }
    onChange({ ...line, moves: [...line.moves, { san }] });
    setPly(at + 1);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return;
      if (e.key === 'ArrowLeft') setPly(Math.max(0, at - 1));
      else if (e.key === 'ArrowRight') setPly(Math.min(played.length, at + 1));
      else if (e.key === 'f' || e.key === 'F') setOrientation((o) => (o === 'white' ? 'black' : 'white'));
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [at, played.length]);

  const m = at > 0 ? line.moves[at - 1] : undefined;
  const ours = at > 0 && ourTurn(at - 1);
  const done = at === line.moves.length && line.moves.length > 0;

  return (
    <div className="boardview creator-line">
      <div className="board-col">
        <Board fen={fen} orientation={orientation} lastMove={at > 0 ? [played[at - 1].from, played[at - 1].to] : undefined} onMove={onMove} />
        <div className="controls">
          <button onClick={() => setPly(0)} disabled={at === 0} title="Go to the start">⏮</button>
          <button onClick={() => setPly(at - 1)} disabled={at === 0} title="Back (Left arrow)">◀</button>
          <button onClick={() => setPly(at + 1)} disabled={at >= played.length} title="Forward (Right arrow)">▶</button>
          <button onClick={() => setPly(played.length)} disabled={at >= played.length} title="Go to the end">⏭</button>
          <button onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))} title="Flip board (F)">⇅ Flip</button>
          <button
            onClick={() => {
              onChange({ ...line, moves: line.moves.slice(0, -1) });
              setPly(Math.min(at, line.moves.length - 1));
            }}
            disabled={line.moves.length === 0}
            title="Remove the last move of this line"
          >
            ✕ Remove last move
          </button>
        </div>
      </div>

      <aside className="side creator-side">
        <div className="creator-row">
          <label className="field grow">
            <span className="field-label">Line name</span>
            <input value={line.title} onChange={(e) => onChange({ ...line, title: e.target.value })} placeholder="e.g. Two Knights Defense" />
          </label>
          <label className="field">
            <span className="field-label">Type</span>
            {isFirst ? (
              <select value="main" disabled><option value="main">Main line</option></select>
            ) : (
              <select value={typeOf(line)} onChange={(e) => onChange(withType(line, e.target.value as LineType))}>
                {LINE_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            )}
          </label>
        </div>
        {!isFirst && (
          <label className="field">
            <span className="field-label">Section (optional)</span>
            <input value={line.group ?? ''} onChange={(e) => onChange({ ...line, group: e.target.value || undefined })} placeholder="Groups lines in the menu, e.g. Sicilian: Najdorf" />
          </label>
        )}

        <div className="creator-moves movelist">
          <button className={`move${at === 0 ? ' active' : ''}`} onClick={() => setPly(0)}>Start</button>
          {line.moves.map((mv, i) => (
            <span key={i} className="move-wrap">
              {i % 2 === 0 && <span className="move-num">{i / 2 + 1}.</span>}
              <button className={`move${at === i + 1 ? ' active' : ''}${mv.text || inherited[i]?.text ? '' : ' unexplained'}`} onClick={() => setPly(i + 1)}>
                {mv.san}
              </button>
            </span>
          ))}
          {line.moves.length === 0 && <span className="muted small"> Play the first move on the board.</span>}
        </div>
        {note && <p className="muted small">{note}</p>}

        {at === 0 ? (
          <label className="field">
            <span className="field-label">Introduction (optional)</span>
            <textarea rows={2} value={line.intro ?? ''} onChange={(e) => onChange({ ...line, intro: e.target.value || undefined })} placeholder="One or two sentences shown before the first move." />
          </label>
        ) : (
          m && (
            <div className="move-editor">
              <div className="move-card-head">
                <span className="move-card-move">{moveLabel(at - 1, m.san)}</span>
                <span className={`who ${ours ? 'ours' : 'theirs'}`}>{ours ? 'Our move' : 'Their move'}</span>
                {m.mistake && <span className="who mistake">The mistake</span>}
              </div>
              <label className="field">
                <span className="field-label">Explanation</span>
                <textarea
                  rows={3}
                  value={m.text ?? ''}
                  onChange={(e) => setMove(at - 1, { text: e.target.value })}
                  placeholder={inherited[at - 1]?.text ? `Same as in another line: ${inherited[at - 1]!.text}` : ours ? 'The idea: …' : 'What this move wants, and how we answer it.'}
                />
              </label>
              {ours && (
                <>
                  <label className="field">
                    <span className="field-label">Hint (shown before you play it)</span>
                    <input
                      value={m.hint ?? ''}
                      onChange={(e) => setMove(at - 1, { hint: e.target.value })}
                      placeholder={inherited[at - 1]?.hint ? `Same as in another line: ${inherited[at - 1]!.hint}` : 'A nudge toward the idea, without naming the move.'}
                    />
                  </label>
                  <label className="toggle small">
                    <input type="checkbox" checked={!!m.mistake} onChange={(e) => setMove(at - 1, { mistake: e.target.checked })} />
                    This is a mistake (to show what not to do)
                  </label>
                </>
              )}
              {at < line.moves.length && (
                <p className="muted small">
                  To make a sub-variation from here, play a different next move on the board. It becomes a new line and
                  keeps this line as it is.
                </p>
              )}
            </div>
          )
        )}

        {done && (
          <div className="move-editor">
            <div className="field-label">At the end of the line</div>
            <label className="field">
              <span className="field-label">How good is the position for us?</span>
              <select value={line.verdict} onChange={(e) => onChange({ ...line, verdict: e.target.value as Verdict })}>
                {VERDICTS.map((v) => <option key={v.value} value={v.value}>{v.label}</option>)}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Our plan from here</span>
              <textarea rows={2} value={line.plans.us} onChange={(e) => onChange({ ...line, plans: { ...line.plans, us: e.target.value } })} />
            </label>
            <label className="field">
              <span className="field-label">Their plan</span>
              <textarea rows={2} value={line.plans.them} onChange={(e) => onChange({ ...line, plans: { ...line.plans, them: e.target.value } })} />
            </label>
          </div>
        )}

        <div className="creator-row">
          <button
            onClick={() => onBranch(line.moves.slice(0, at).map((x) => ({ san: x.san })), `${line.title.trim() || 'Line'}: sub-variation`)}
            title="Start a new line with the moves up to this point"
          >
            ⑂ Branch from here
          </button>
          <span className="spacer" />
          {confirmDelete ? (
            <span className="confirm">
              Delete this line?
              <button className="danger" onClick={onDelete}>Yes</button>
              <button onClick={() => setConfirmDelete(false)}>No</button>
            </span>
          ) : (
            <button onClick={() => setConfirmDelete(true)}>Delete line</button>
          )}
        </div>
      </aside>
    </div>
  );
}

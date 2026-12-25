import type { Course } from '../courses/types';
import { studyable, useCustomCourses } from '../custom/customCourses';
import { courseStats, crownOf, useProgress } from '../practice/progress';
import { useSettings } from '../settings/settings';
import { Crown } from '../trainer/Feedback';
import { StatsLine } from './PracticeScreen';

interface Props {
  onBack: () => void;
  onOpenCourse: (course: Course) => void;
  /** Opens the Course Creator: on this course, or a new one. */
  onEdit: (courseId?: string) => void;
}

/** The courses the player made in the Course Creator (from the Library's "Custom Courses" button). */
export default function CustomCoursesScreen({ onBack, onOpenCourse, onEdit }: Props) {
  const list = useCustomCourses();
  const progress = useProgress();
  const dust = useSettings().dustyCrowns;
  return (
    <div className="screen practice-picker">
      <div className="screen-head">
        <button className="link" onClick={onBack}>← Library</button>
        <h2>Custom Courses</h2>
        <span className="spacer" />
        <button className="primary" onClick={() => onEdit()}>+ Make a new course</button>
      </div>
      {list.length === 0 && (
        <p className="muted">
          You haven't made any courses yet. Use the Course Creator to make your own: play the moves on the board,
          write what each move is for, and add sub-variations.
        </p>
      )}
      {list.map((raw) => {
        const c = studyable(raw);
        const ready = c.lines.length > 0;
        const s = ready ? courseStats(progress, c) : undefined;
        return (
          <div key={c.id} className="practice-row">
            <div className="practice-row-main">
              <div className="practice-row-title">
                {c.title} <span className="muted">· for {c.side === 'white' ? 'White' : 'Black'}</span>
                {ready && crownOf(progress, c, dust) !== 'none' && <> <Crown kind={crownOf(progress, c, dust) as 'shiny' | 'dusty'} size={18} /></>}
              </div>
              <div className="small">
                {!ready ? (
                  <span className="muted">No moves yet. Open it in the Course Creator to add some.</span>
                ) : s?.started ? (
                  <StatsLine s={s} />
                ) : (
                  <span className="muted">{c.lines.length} line{c.lines.length === 1 ? '' : 's'}, not practiced yet</span>
                )}
              </div>
            </div>
            <button onClick={() => onEdit(c.id)}>✎ Edit</button>
            <button className="primary" disabled={!ready} onClick={() => onOpenCourse(c)}>Open course</button>
          </div>
        );
      })}
    </div>
  );
}

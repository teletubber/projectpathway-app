import MiniBoard from '../board/MiniBoard';
import { courses } from '../courses/registry';
import { sectionTopics, type Section } from '../courses/sections';
import type { Course } from '../courses/types';
import { lineStart } from '../courses/validate';
import { courseStats, crownOf, today, useProgress } from '../practice/progress';
import { useSettings } from '../settings/settings';
import { Crown } from '../trainer/Feedback';
import { StatsLine } from './PracticeScreen';

const HELP: Record<Exclude<Section, 'opening'>, string> = {
  midgame: 'What to do once the opening is over: how to attack, how to find a plan, and how to win or save a game. Each lesson starts from a set position.',
  endgame: 'What to do when most pieces are gone. New here? Start with Basic Checkmates and work your way down.',
};

/** The Midgames and Endgames tabs of the library. */
export default function SectionCourses({ section, query, onOpenCourse }: {
  section: Exclude<Section, 'opening'>;
  query: string;
  onOpenCourse: (course: Course) => void;
}) {
  const progress = useProgress();
  const { dustyCrowns } = useSettings();
  const day = today();
  const topics = sectionTopics(courses, section, query);
  return (
    <>
      <p className="library-help muted">{HELP[section]}</p>
      <div className="tree">
        {topics.length === 0 && <p className="muted empty-msg">No {section} courses match. Try another word.</p>}
        {topics.map(({ topic, courses: list }) => (
          <section key={topic} className="topic">
            <h3>{topic}</h3>
            <div className="topic-courses">
              {list.map((c) => {
                const s = courseStats(progress, c, day);
                const crown = crownOf(progress, c, dustyCrowns);
                return (
                  <button key={c.id} className="topic-course" onClick={() => onOpenCourse(c)}>
                    <MiniBoard fen={lineStart(c.lines[0])} size={96} orientation={c.side} />
                    <span className="topic-course-text">
                      <span className="topic-course-title">{c.title} {crown !== 'none' && <Crown kind={crown} size={18} />}</span>
                      <span className="muted small topic-course-summary">{c.overview.summary}</span>
                      <span className="small">{s.started ? <StatsLine s={s} /> : <span className="muted">{c.lines.length} lessons · not started yet</span>}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}

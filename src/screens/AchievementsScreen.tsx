import { achievements, statistics, unlocked, type Achievement } from '../achievements/achievements';
import { useAllCourses, useCustomCourses } from '../custom/customCourses';
import BeltIcon from '../dojo/BeltIcon';
import { PartBars } from '../dojo/DojoScreen';
import { useProgress } from '../practice/progress';
import { useSettings } from '../settings/settings';

export default function AchievementsScreen() {
  const progress = useProgress();
  const courses = useAllCourses();
  const extra = { favorites: useSettings().favorites.length, customCourses: useCustomCourses() };
  const list = achievements(progress, courses, extra);
  const stats = statistics(progress, courses, extra);
  const done = list.filter(unlocked).length;
  // Unlocked first, then the closest to unlocking.
  const sorted = list.filter((a) => !a.belt).sort((a, b) => Number(unlocked(b)) - Number(unlocked(a)) || b.have / b.goal - a.have / a.goal);

  return (
    <div className="screen achievements-screen">
      <h2>Achievements <span className="muted">· {done} of {list.length} unlocked</span></h2>

      <h3>Your statistics</h3>
      <div className="stat-grid">
        {stats.map((s) => (
          <div key={s.label} className="stat-card">
            <div className="stat-label">{s.label}</div>
            <div className="stat-value">{s.value}</div>
            {s.note && <div className="stat-note muted">{s.note}</div>}
          </div>
        ))}
      </div>

      <h3>The Dojo</h3>
      <div className="achievement-grid">
        {list.filter((a) => a.belt).map((a) => <AchievementCard key={a.id} a={a} />)}
      </div>

      <h3>Achievements</h3>
      <div className="achievement-grid">
        {sorted.map((a) => <AchievementCard key={a.id} a={a} />)}
      </div>
    </div>
  );
}

function AchievementCard({ a }: { a: Achievement }) {
  const got = unlocked(a);
  return (
    <div className={`achievement${got ? ' got' : ''}`}>
      <div className="achievement-icon" aria-hidden="true">{a.belt ? <BeltIcon belt={a.belt} size={44} /> : a.icon}</div>
      <div className="achievement-text">
        <div className="achievement-title">{a.title}</div>
        <div className="achievement-desc">{a.description}</div>
        {got ? (
          <div className="achievement-done">Unlocked</div>
        ) : a.parts ? (
          <PartBars parts={a.parts} />
        ) : (
          <div className="achievement-bar" title={`${a.have} of ${a.goal}`}>
            <div style={{ width: `${(100 * a.have) / a.goal}%` }} />
            <span>{a.have} / {a.goal}</span>
          </div>
        )}
      </div>
    </div>
  );
}

import { BOARD_THEMES, updateSettings, useSettings } from '../settings/settings';
import CoachSettings from '../coach/CoachSettings';
import AccountSettings from '../analysis/AccountSettings';
import AboutSettings from '../about/AboutSettings';
import { streakOf, useProgress } from '../practice/progress';

/** A small picture of four squares in a theme's colors. */
function Swatch({ light, dark }: { light: string; dark: string }) {
  return (
    <span className="swatch" aria-hidden="true">
      <span style={{ background: light }} />
      <span style={{ background: dark }} />
      <span style={{ background: dark }} />
      <span style={{ background: light }} />
    </span>
  );
}

export default function SettingsScreen() {
  const settings = useSettings();
  const streak = streakOf(useProgress());
  return (
    <div className="screen settings-screen">
      <h2>Settings</h2>

      <AccountSettings />

      <CoachSettings />

      <section className="settings-section">
        <h3>Practice streak</h3>
        <label className="toggle-row">
          <input type="checkbox" checked={settings.streak} onChange={(e) => updateSettings({ streak: e.target.checked })} />
          <span>
            Show my streak in the top bar
            <span className="muted small block">
              The flame counts the days in a row you've practiced a course, solved a puzzle or played a game against Stockfish. It lights up once you've practiced today.
              {streak.count > 0 && ` Your streak right now: ${streak.count} day${streak.count === 1 ? '' : 's'}.`}
            </span>
          </span>
        </label>
      </section>

      <section className="settings-section">
        <h3>Mastery crowns</h3>
        <label className="toggle-row">
          <input type="checkbox" checked={settings.dustyCrowns} onChange={(e) => updateSettings({ dustyCrowns: e.target.checked })} />
          <span>
            Dusty crowns
            <span className="muted small block">
              A mastered course's crown gets dusty after 3 months without practice. Practice any line of the course to
              clean it. Turn this off to keep every crown shiny.
            </span>
          </span>
        </label>
      </section>

      <section className="settings-section">
        <h3>Board colors</h3>
        <div className="theme-list">
          {BOARD_THEMES.map((t) => (
            <button
              key={t.id}
              className={`theme-choice${settings.boardTheme === t.id ? ' on' : ''}`}
              onClick={() => updateSettings({ boardTheme: t.id })}
              aria-pressed={settings.boardTheme === t.id}
            >
              <Swatch light={t.light} dark={t.dark} />
              <span>{t.name}</span>
            </button>
          ))}
        </div>
      </section>

      <AboutSettings />
    </div>
  );
}

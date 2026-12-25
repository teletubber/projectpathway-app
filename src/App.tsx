import { useEffect, useState } from 'react';
import logo from './assets/logo.png';
import LibraryScreen from './screens/LibraryScreen';
import ExploreScreen from './screens/ExploreScreen';
import AnalysisScreen from './screens/AnalysisScreen';
import CourseScreen from './screens/CourseScreen';
import PracticeScreen from './screens/PracticeScreen';
import PuzzlesScreen from './screens/PuzzlesScreen';
import SettingsScreen from './screens/SettingsScreen';
import AchievementsScreen from './screens/AchievementsScreen';
import CreatorScreen from './screens/CreatorScreen';
import CustomCoursesScreen from './screens/CustomCoursesScreen';
import StreakFlame from './components/StreakFlame';
import { nodeByName, type TreeNode } from './library/openings';
import { coursesFor } from './courses/registry';
import type { Course } from './courses/types';
import { isCustom, useAllCourses, useCustomCourses } from './custom/customCourses';
import { newlyEarned } from './achievements/achievements';
import { updateProgress, useProgress } from './practice/progress';
import { boardBackground, useSettings } from './settings/settings';
import { onOpenSettings } from './settings/openSettings';

type Screen =
  | { name: 'library' }
  | { name: 'custom' }
  | { name: 'explore'; node: TreeNode }
  | { name: 'course'; course: Course; lineId?: string; fromRepertoire?: boolean }
  | { name: 'analysis' }
  | { name: 'practice'; start?: { courseId: string; at: number }; repertoire?: boolean }
  | { name: 'puzzles'; mistakes?: boolean; at?: number }
  | { name: 'creator'; courseId?: string; at: number }
  | { name: 'achievements' }
  | { name: 'settings' };

export default function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'library' });
  const tab =
    screen.name === 'analysis' || screen.name === 'practice' || screen.name === 'puzzles' || screen.name === 'creator' || screen.name === 'settings' || screen.name === 'achievements'
      ? screen.name
      : screen.name === 'course' && screen.fromRepertoire
        ? 'practice'
        : 'library';
  const toLibrary = () => setScreen({ name: 'library' });
  const toCustom = () => setScreen({ name: 'custom' });
  const settings = useSettings();

  useEffect(() => onOpenSettings(() => setScreen({ name: 'settings' })), []);

  // Save crowns and achievements as soon as they are earned.
  const progress = useProgress();
  const allCourses = useAllCourses();
  const customCourses = useCustomCourses();
  const favorites = settings.favorites.length;
  useEffect(() => {
    const save = newlyEarned(progress, allCourses, { favorites, customCourses });
    if (save) updateProgress(save);
    // allCourses only changes with customCourses.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progress, customCourses, favorites]);

  // Clicking an opening opens its course if it has exactly one. With no course,
  // or with one for each side, it opens the Explore view, which offers both.
  const open = (node: TreeNode) => {
    const list = coursesFor(node.fullName);
    setScreen(list.length === 1 ? { name: 'course', course: list[0] } : { name: 'explore', node });
  };
  const explore = (node: TreeNode) => setScreen({ name: 'explore', node });
  const edit = (courseId?: string) => setScreen({ name: 'creator', courseId, at: Date.now() });

  const tabButton = (name: Screen['name'], label: string, go: () => void) => (
    <button className={`tab${tab === name ? ' active' : ''}`} onClick={go}>
      {label}
    </button>
  );

  return (
    <div className="app">
      {/* The board colors from Settings (brown is chessground's own picture). */}
      {settings.boardTheme !== 'brown' && <style>{`.app cg-board { background-image: ${boardBackground(settings.boardTheme)}; }`}</style>}
      <nav className="topbar">
        <span className="brand"><img src={logo} alt="" className="brand-logo" />ProjectPathway</span>
        {tabButton('library', 'Library', toLibrary)}
        {tabButton('analysis', 'Analysis', () => setScreen({ name: 'analysis' }))}
        {tabButton('practice', 'Practice', () => setScreen({ name: 'practice' }))}
        {tabButton('puzzles', 'Puzzles', () => setScreen({ name: 'puzzles' }))}
        {tabButton('creator', 'Course Creator', () => edit())}
        {tabButton('achievements', 'Achievements', () => setScreen({ name: 'achievements' }))}
        {tabButton('settings', 'Settings', () => setScreen({ name: 'settings' }))}
        <span className="spacer" />
        {settings.streak && <StreakFlame />}
        <span className="version muted">v{window.pathway?.versions.app ?? ''}</span>
      </nav>
      <div className="content">
        {/* The library stays mounted so it keeps its open branches and scroll position. */}
        <div style={{ display: screen.name === 'library' ? 'contents' : 'none' }}>
          <LibraryScreen
            onOpen={open}
            onOpenCourse={(course) => setScreen({ name: 'course', course })}
            onPractice={() => setScreen({ name: 'practice' })}
            onCustomCourses={toCustom}
          />
        </div>
        {screen.name === 'custom' && (
          <CustomCoursesScreen
            onBack={toLibrary}
            onOpenCourse={(course) => setScreen({ name: 'course', course })}
            onEdit={edit}
          />
        )}
        {screen.name === 'explore' && (
          <ExploreScreen
            node={screen.node}
            onBack={toLibrary}
            onOpen={explore}
            onOpenCourse={(course, lineId) => setScreen({ name: 'course', course, lineId })}
          />
        )}
        {screen.name === 'course' && (
          <CourseScreen
            key={`${screen.course.id} ${screen.lineId ?? ''}`}
            course={screen.course}
            initialLine={screen.lineId}
            onBack={screen.fromRepertoire ? () => setScreen({ name: 'practice', repertoire: true }) : isCustom(screen.course) ? toCustom : toLibrary}
            backLabel={screen.fromRepertoire ? 'My Repertoire' : isCustom(screen.course) ? 'Custom Courses' : 'Library'}
            onExplore={
              nodeByName(screen.course.opening)
                ? () => explore(nodeByName(screen.course.opening)!)
                : undefined
            }
            onEdit={isCustom(screen.course) ? () => edit(screen.course.id) : undefined}
            onPractice={() => setScreen({ name: 'practice', start: { courseId: screen.course.id, at: Date.now() } })}
          />
        )}
        {screen.name === 'analysis' && (
          <AnalysisScreen
            onOpenCourse={(course, lineId) => setScreen({ name: 'course', course, lineId })}
            onPuzzles={() => setScreen({ name: 'puzzles', mistakes: true, at: Date.now() })}
          />
        )}
        {screen.name === 'practice' && (
          <PracticeScreen
            key={screen.start?.at ?? (screen.repertoire ? 'repertoire' : 0)}
            start={screen.start}
            repertoire={screen.repertoire}
            onAnalysis={() => setScreen({ name: 'analysis' })}
            onOpenLine={(course, lineId) => setScreen({ name: 'course', course, lineId, fromRepertoire: true })}
          />
        )}
        {screen.name === 'puzzles' && (
          <PuzzlesScreen
            key={screen.at ?? 0}
            startMistakes={screen.mistakes}
            onAnalysis={() => setScreen({ name: 'analysis' })}
          />
        )}
        {screen.name === 'creator' && (
          <CreatorScreen
            key={screen.at}
            initialCourseId={screen.courseId}
            onOpenCourse={(course) => setScreen({ name: 'course', course })}
          />
        )}
        {screen.name === 'achievements' && <AchievementsScreen />}
        {screen.name === 'settings' && <SettingsScreen />}
      </div>
    </div>
  );
}

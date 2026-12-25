import { memo, useMemo, useState } from 'react';
import MiniBoard from '../board/MiniBoard';
import {
  filterTree, filtersActive, formatMoves, matchesFilters, NO_FILTERS, searchNodes, TAG_LABEL, TAGS, tree,
  type Filters, type Tag, type TreeNode,
} from '../library/openings';
import { courseSidesFor, coverageFor, ownCoursesFor } from '../courses/registry';
import { courseNote, type Section } from '../courses/sections';
import SectionTabs from '../components/SectionTabs';
import SectionCourses from './SectionCourses';
import { useAllCourses } from '../custom/customCourses';
import type { Course } from '../courses/types';
import { countKeys, courseKeys, courseStats, crownOf, today, useProgress, type Crown as CrownKind, type Progress } from '../practice/progress';
import { toggleFavorite, useSettings } from '../settings/settings';
import { Crown } from '../trainer/Feedback';
import { StatsLine, ToPracticeText } from './PracticeScreen';

interface Props {
  onOpen: (node: TreeNode) => void;
  onOpenCourse: (course: Course) => void;
  onPractice: () => void;
  onCustomCourses: () => void;
}

/** Today's practice, and the courses the player has started, at the top of the library. */
function PracticePanel({ onOpenCourse, onPractice }: Pick<Props, 'onOpenCourse' | 'onPractice'>) {
  const progress = useProgress();
  const courses = useAllCourses();
  const day = today();
  const all = countKeys(progress, courses.flatMap(courseKeys), day);
  const waiting = all.due + all.fresh;
  const started = courses
    .map((c) => ({ c, s: courseStats(progress, c, day) }))
    .filter((x) => x.s.started)
    .sort((a, b) => (b.s.lastStudied ?? '').localeCompare(a.s.lastStudied ?? ''));

  return (
    <div className="practice-panel">
      <div className="due-banner">
        <div>
          <div className="due-title">{started.length ? 'Keep practicing' : 'Ready to learn'}</div>
          <div className="muted small">
            {started.length
              ? waiting > 0
                ? `${waiting} position${waiting === 1 ? '' : 's'} ready to practice in your courses.`
                : 'You have practiced everything for now. Great work!'
              : 'Pick a course below, or start practice to learn your first lines.'}
          </div>
        </div>
        <button className={waiting > 0 ? 'primary big' : ''} onClick={onPractice}>
          Practice
        </button>
      </div>
      {started.length > 0 && (
        <div className="your-courses">
          <div className="filter-label">Your courses</div>
          {started.map(({ c, s }) => (
            <button key={c.id} className="your-course" onClick={() => onOpenCourse(c)}>
              <span className="your-course-title">
                {c.title} <span className="muted">· {courseNote(c)}</span>
              </span>
              <span className="small"><StatsLine s={s} /></span>
              <span className="small"><ToPracticeText due={s.due} fresh={s.fresh} /></span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// A grouping node has no position of its own: use the main line below it.
const coverageOf = (n: TreeNode) => coverageFor(n.fullName, (n.entries.length ? n.entries : [n.main]).map((e) => e.fen));
const courseSideOf = (n: TreeNode) => {
  const own = courseSidesFor(n.fullName);
  return own.length ? own : [...new Set(coverageOf(n).map((c) => c.course.side))];
};

/** The best crown among the opening's own courses. */
function crownForNode(p: Progress, n: TreeNode, dust: boolean): CrownKind {
  const crowns = ownCoursesFor(n.fullName).map((c) => crownOf(p, c, dust));
  return crowns.includes('shiny') ? 'shiny' : crowns.includes('dusty') ? 'dusty' : 'none';
}

function Badge({ node }: { node: TreeNode }) {
  const sides = courseSidesFor(node.fullName).map((s) => (s === 'white' ? 'White' : 'Black'));
  if (sides.length) {
    return <span className="badge ready">{sides.length > 1 ? 'Courses for White and Black' : `Course for ${sides[0]}`}</span>;
  }
  const covered = [...new Set(coverageOf(node).map((c) => (c.course.side === 'white' ? 'White' : 'Black')))];
  if (covered.length) {
    return (
      <span className="badge covered" title="This variation is taught inside a bigger course. Click to see where.">
        {covered.length > 1 ? 'In courses for White and Black' : `In the course for ${covered[0]}`}
      </span>
    );
  }
  return <span className="badge">Course coming</span>;
}

const Row = memo(function Row({
  node, depth, expanded, onToggle, onOpen, showPath,
}: {
  node: TreeNode;
  depth: number;
  expanded: boolean;
  onToggle?: () => void;
  onOpen: () => void;
  showPath?: boolean;
}) {
  const hasChildren = node.children.length > 0;
  const isRoot = depth === 0 && !showPath;
  const settings = useSettings();
  const progress = useProgress();
  const favorite = settings.favorites.includes(node.fullName);
  const crown = isRoot ? 'none' : crownForNode(progress, node, settings.dustyCrowns);
  return (
    <div className={`row${isRoot ? ' root' : ''}`} style={{ paddingLeft: 8 + depth * 22 }}>
      <button
        className={`chevron${hasChildren ? '' : ' empty'}`}
        onClick={onToggle}
        disabled={!hasChildren}
        aria-label={expanded ? 'Collapse' : 'Expand'}
      >
        {hasChildren ? (expanded ? '▾' : '▸') : ''}
      </button>
      <div className="row-main" onClick={isRoot ? onToggle : onOpen} role="button">
        <MiniBoard fen={node.main.fen} lastMove={node.main.last} size={isRoot ? 52 : 60} />
        <div className="row-text">
          <div className="row-title">
            <span className="row-name">{showPath && depth === 0 ? node.fullName : node.label}</span>
            {crown !== 'none' && <Crown kind={crown} size={18} />}
            {node.main.eco && <span className="eco">{node.main.eco}</span>}
            {hasChildren && <span className="count">{node.count} lines</span>}
          </div>
          <div className="row-moves">{formatMoves(node.main.moves)}</div>
          {!isRoot && (
            <div className="row-tags">
              <span className={`side-pill ${node.side}`} title="Who chooses this opening">
                {node.side === 'white' ? 'White plays it' : 'Black plays it'}
              </span>
              {node.tags.map((t) => (
                <span key={t} className="tag">{TAG_LABEL[t]}</span>
              ))}
            </div>
          )}
        </div>
        {!isRoot && <Badge node={node} />}
        {!isRoot && (
          <button
            className={`fav-star${favorite ? ' on' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              toggleFavorite(node.fullName);
            }}
            title={favorite ? 'Remove from favorites' : 'Add to favorites'}
            aria-label={favorite ? 'Remove from favorites' : 'Add to favorites'}
            aria-pressed={favorite}
          >
            {favorite ? '★' : '☆'}
          </button>
        )}
      </div>
    </div>
  );
});

function Branch({
  node, depth, expanded, toggle, onOpen, showPath,
}: {
  node: TreeNode;
  depth: number;
  expanded: Set<string>;
  toggle: (id: string) => void;
  onOpen: (node: TreeNode) => void;
  showPath?: boolean;
}) {
  const open = expanded.has(node.id);
  return (
    <>
      <Row
        node={node}
        depth={depth}
        expanded={open}
        onToggle={() => toggle(node.id)}
        onOpen={() => onOpen(node)}
        showPath={showPath}
      />
      {open &&
        node.children.map((c) => (
          <Branch key={c.id} node={c} depth={depth + 1} expanded={expanded} toggle={toggle} onOpen={onOpen} showPath={showPath} />
        ))}
    </>
  );
}

function Segmented<T extends string>({
  label, value, options, onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="filter-group">
      <span className="filter-label">{label}</span>
      <div className="segmented">
        {options.map((o) => (
          <button key={o.value} className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

const SEARCH_HINT: Record<Section, string> = {
  opening: 'Search by name, ECO code or style (e.g. Fried Liver, C50, gambit)',
  midgame: 'Search midgame courses (e.g. attack, isolated pawn, defend)',
  endgame: 'Search endgame courses (e.g. checkmate, rook, draw)',
};

export default function LibraryScreen({ onOpen, onOpenCourse, onPractice, onCustomCourses }: Props) {
  const [section, setSection] = useState<Section>('opening');
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set([tree[0].id]));
  const [resultExpanded, setResultExpanded] = useState<Set<string>>(() => new Set());

  const searching = query.trim().length > 0;
  const filtering = filtersActive(filters);
  const settings = useSettings();
  const progress = useProgress();
  // Favorites and mastery only matter while that filter is on.
  const onlyKey = filters.only === 'favorites' ? settings.favorites.join('|') : filters.only === 'mastered' ? progress : null;
  const results = useMemo(() => {
    const only = (n: TreeNode) =>
      filters.only === 'favorites'
        ? settings.favorites.includes(n.fullName)
        : crownForNode(progress, n, false) !== 'none';
    if (searching) {
      const seen = new Set<string>();
      return searchNodes(query, 2000)
        .filter((n) => matchesFilters(n, filters, courseSideOf(n), only))
        .filter((n) => (seen.has(n.fullName) ? false : (seen.add(n.fullName), true)))
        .slice(0, 200);
    }
    if (filtering) return filterTree(filters, courseSideOf, only);
    return [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, filters, searching, filtering, onlyKey]);

  const toggleIn = (set: typeof setExpanded) => (id: string) =>
    set((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleTag = (t: Tag) =>
    setFilters((f) => ({ ...f, tags: f.tags.includes(t) ? f.tags.filter((x) => x !== t) : [...f.tags, t] }));

  return (
    <div className="library">
      <div className="library-head">
        <h2>Library</h2>
        <button className="custom-courses-button" onClick={onCustomCourses}>★ Custom Courses</button>
        <SectionTabs value={section} onChange={setSection} />
        <input
          className="search"
          type="search"
          placeholder={SEARCH_HINT[section]}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoFocus
        />
      </div>

      {!searching && (section !== 'opening' || !filtering) && <PracticePanel onOpenCourse={onOpenCourse} onPractice={onPractice} />}

      {section === 'opening' ? (
        <>
          <div className="filters">
            <Segmented
              label="Who plays it"
              value={filters.side}
              options={[
                { value: 'any', label: 'Both' },
                { value: 'white', label: 'White' },
                { value: 'black', label: 'Black' },
              ]}
              onChange={(side) => setFilters((f) => ({ ...f, side }))}
            />
            <Segmented
              label="Show"
              value={filters.only}
              options={[
                { value: 'all', label: 'All' },
                { value: 'favorites', label: '★ Favorites' },
                { value: 'mastered', label: '👑 Mastered' },
              ]}
              onChange={(only) => setFilters((f) => ({ ...f, only }))}
            />
            <Segmented
              label="Course"
              value={filters.course}
              options={[
                { value: 'any', label: 'Any' },
                { value: 'white', label: 'Course for White' },
                { value: 'black', label: 'Course for Black' },
              ]}
              onChange={(course) => setFilters((f) => ({ ...f, course }))}
            />
            <div className="filter-group tags-group">
              <span className="filter-label">Style</span>
              <div className="chips">
                {TAGS.map((t) => (
                  <button
                    key={t.id}
                    className={`chip${filters.tags.includes(t.id) ? ' on' : ''}`}
                    onClick={() => toggleTag(t.id)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
            {(filtering || searching) && (
              <button
                className="link clear"
                onClick={() => {
                  setFilters(NO_FILTERS);
                  setQuery('');
                }}
              >
                Clear all
              </button>
            )}
          </div>

          <p className="library-help muted">
            {searching || filtering
              ? `${results.length}${results.length >= 200 ? '+' : ''} matching opening${results.length === 1 ? '' : 's'}. Click ▸ to see variations, or click an opening to study it.`
              : 'Click ▸ to see the variations inside an opening. Click an opening to study it on the board.'}
          </p>

          <div className="tree">
            {searching || filtering ? (
              results.length ? (
                results.map((n) => (
                  <Branch
                    key={n.id}
                    node={n}
                    depth={0}
                    expanded={resultExpanded}
                    toggle={toggleIn(setResultExpanded)}
                    onOpen={onOpen}
                    showPath
                  />
                ))
              ) : (
                <p className="muted empty-msg">
                  {filters.only === 'favorites' && !settings.favorites.length
                    ? 'No favorites yet. Click the ☆ star on any opening to add it.'
                    : filters.only === 'mastered'
                      ? 'No mastered courses yet. Master every line of a course (10 Perfects each) to earn its crown.'
                      : 'No openings match. Try removing a filter.'}
                </p>
              )
            ) : (
              tree.map((root) => (
                <Branch key={root.id} node={root} depth={0} expanded={expanded} toggle={toggleIn(setExpanded)} onOpen={onOpen} />
              ))
            )}
          </div>
        </>
      ) : (
        <SectionCourses section={section} query={query} onOpenCourse={onOpenCourse} />
      )}
    </div>
  );
}

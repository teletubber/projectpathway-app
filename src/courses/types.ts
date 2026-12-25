// The course file format. One JSON file per course in the courses/ folder.
// Documented for humans in BRIEF.md ("Course file format").

export type Color = 'green' | 'red' | 'blue' | 'yellow';

export interface CourseArrow {
  from: string;
  /** Leave out to circle the `from` square instead of drawing an arrow. */
  to?: string;
  color?: Color;
}

export interface CourseMove {
  /** The move in standard notation, e.g. "Nf3", "O-O", "exd5". */
  san: string;
  /**
   * 1–3 sentences: what the move does and why. Required the first time a
   * position appears in the course; later lines that repeat the same moves
   * may leave it out and reuse the earlier text.
   */
  text?: string;
  /**
   * For our moves: a nudge shown before the player makes the move (when
   * hints are on). It should point at the idea without naming the move.
   * Required for our moves, except in traps to avoid (which are watched,
   * not played); may be left out where an earlier line already gave one.
   */
  hint?: string;
  arrows?: CourseArrow[];
  highlights?: Record<string, Color>;
  /**
   * Marks a deliberate mistake by our side (used in traps against us, to
   * show what NOT to do). The engine check expects these to lose.
   */
  mistake?: boolean;
  /**
   * Explains an engine-check flag on this move that we are keeping on
   * purpose (e.g. "Stockfish prefers d4, but h3 is simpler at club level").
   */
  engineNote?: string;
}

/** What the course claims about the position at the end of a line, for our side. */
export type Verdict = 'good-for-us' | 'equal' | 'playable' | 'bad-for-us';

export interface CourseLine {
  /** Short unique id within the course, e.g. "main", "two-knights", "trap-legal". */
  id: string;
  title: string;
  kind: 'main' | 'variation' | 'trap';
  /**
   * Optional section name for the course menu, e.g. "Two Knights Defense".
   * Lines without one go under "Main line", "Common replies" or the trap
   * headings. Sections appear in the order their first line appears.
   */
  group?: string;
  /** For traps: "us" = a trap we can set; "them" = a trap to avoid falling into. */
  trapFor?: 'us' | 'them';
  /** Optional 1–2 sentence introduction shown before the first move. */
  intro?: string;
  /**
   * The position the line starts from, as a FEN. Leave out for the normal
   * starting position. Midgame and endgame lines always have one.
   */
  start?: string;
  /** All moves from the starting position (or from `start`). */
  moves: CourseMove[];
  /** "What to do now" at the end of the line. */
  plans: { us: string; them: string };
  verdict: Verdict;
  /** Optional Lichess opening name that this line reaches (checked by the accuracy script). */
  opening?: string;
  /** Explains an engine-check flag on the final position that we are keeping on purpose. */
  engineNote?: string;
}

export interface Course {
  /** File name without .json, e.g. "italian-game". */
  id: string;
  title: string;
  /** Set for midgame and endgame courses. Opening courses leave it out. */
  section?: 'midgame' | 'endgame';
  /** For midgame and endgame courses: the heading it stands under in the library. */
  topic?: string;
  /** For midgame and endgame courses: its place in the section, lowest first. */
  order?: number;
  /**
   * Full Lichess name of the library node this course belongs to, e.g.
   * "Italian Game". Empty for midgame and endgame courses.
   */
  opening: string;
  /** The side the course teaches. */
  side: 'white' | 'black';
  /** "draft" courses show a Draft badge. */
  status: 'draft' | 'ready';
  overview: {
    /** What the opening is trying to do, in plain words. */
    summary: string;
    /** Who it suits. */
    suits: string;
    /** 3–5 key ideas. */
    keyIdeas: string[];
  };
  lines: CourseLine[];
}

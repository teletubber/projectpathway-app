// Turns the Lichess openings list into the library tree:
//   first move  →  opening family  →  variations (nested by name)
import { Chess } from 'chess.js';
import raw from '../data/openings.generated.json';
import tagData from '../../data/opening-tags.json';

export interface Opening {
  eco: string;
  /** Full Lichess name, e.g. "Italian Game: Two Knights Defense, Fried Liver Attack". */
  name: string;
  moves: string[];
  fen: string;
  /** Squares of the last move, for highlighting on preview boards. */
  last?: [string, string];
}

export interface TreeNode {
  id: string;
  /** Short label shown in the tree (the last part of the name). */
  label: string;
  /** Full opening name. */
  fullName: string;
  /** The Lichess entries with exactly this name (sometimes several move orders). */
  entries: Opening[];
  /** Entry shown for this node: its own shortest line, or the shortest line below it. */
  main: Opening;
  /** True when the dataset has no entry with exactly this name (a grouping node). */
  isGroup: boolean;
  children: TreeNode[];
  /** Number of named openings in this node and below. */
  count: number;
  /** Style tags, inherited from parents (see data/opening-tags.json). */
  tags: Tag[];
  /** Tags set on this node itself (not inherited), used to pick which nodes a tag filter lists. */
  ownTags: Tag[];
  /** Who chooses this opening: the side whose move gives it its name. */
  side: 'white' | 'black';
}

export const TAGS = [
  { id: 'aggressive', label: 'Aggressive' },
  { id: 'solid', label: 'Solid / defensive' },
  { id: 'counter-attack', label: 'Counter-attack' },
  { id: 'gambit', label: 'Gambit' },
  { id: 'traps', label: 'Traps' },
  { id: 'positional', label: 'Positional' },
  { id: 'heavy-theory', label: 'Heavy theory' },
  { id: 'easy-to-learn', label: 'Easy to learn' },
  { id: 'offbeat', label: 'Offbeat' },
] as const;
export type Tag = (typeof TAGS)[number]['id'];
export const TAG_LABEL = Object.fromEntries(TAGS.map((t) => [t.id, t.label])) as Record<Tag, string>;

export const openings: Opening[] = raw as Opening[];

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const FIRST_MOVES: { move: string | null; label: string }[] = [
  { move: 'e4', label: "King's Pawn (1.e4)" },
  { move: 'd4', label: "Queen's Pawn (1.d4)" },
  { move: 'c4', label: 'English (1.c4)' },
  { move: 'Nf3', label: 'Réti / Zukertort (1.Nf3)' },
  { move: null, label: 'Other first moves' },
];

// Popular families first (roughly what club players meet most); the rest alphabetically.
const POPULAR = [
  'Italian Game', 'Ruy Lopez', 'Scotch Game', "King's Gambit", 'Sicilian Defense', 'French Defense',
  'Caro-Kann Defense', 'Scandinavian Defense', 'Pirc Defense', 'Modern Defense', 'Alekhine Defense',
  "Petrov's Defense", 'Vienna Game', 'Four Knights Game', 'Philidor Defense', "Bishop's Opening",
  "Queen's Gambit", 'London System', 'Slav Defense', 'Semi-Slav Defense', "King's Indian Defense",
  'Nimzo-Indian Defense', "Queen's Indian Defense", 'Grünfeld Defense', 'Dutch Defense', 'Catalan Opening',
  'Benoni Defense', 'Benko Gambit', 'Trompowsky Attack', 'Colle System', "Queen's Pawn Game",
  'English Opening', 'Réti Opening', 'Zukertort Opening', "King's Indian Attack",
];

/**
 * Splits a Lichess name into tree levels. "X Accepted"/"X Declined" and
 * "X, with Y" families are grouped under "X", so e.g. Queen's Gambit
 * Accepted and Declined sit together under Queen's Gambit.
 */
export function namePath(name: string): string[] {
  const [family, rest] = name.split(/: (.*)/s);
  const path: string[] = [];
  const acc = /^(.*) (Accepted|Declined)$/.exec(family);
  const withMatch = /^(.*?), with (.*)$/.exec(family);
  if (acc) path.push(acc[1], family);
  else if (withMatch) path.push(withMatch[1], family);
  else path.push(family);
  if (rest) path.push(...rest.split(', '));
  return path;
}

function finish(node: TreeNode, depth: number): TreeNode {
  node.children.forEach((c) => finish(c, depth + 1));
  if (node.entries.length) {
    node.entries.sort((a, b) => a.moves.length - b.moves.length);
    node.main = node.entries[0];
  } else {
    node.main = node.children.map((c) => c.main).sort((a, b) => a.moves.length - b.moves.length)[0];
  }
  node.count = node.entries.length + node.children.reduce((s, c) => s + c.count, 0);
  if (depth === 0) {
    // Families: well-known ones first (in the order above), then by size.
    // Small transposition families (a handful of lines) don't jump the queue.
    const rank = (n: TreeNode) => {
      const p = POPULAR.indexOf(n.label);
      return p !== -1 && n.count >= 10 ? p : 999;
    };
    node.children.sort((a, b) => rank(a) - rank(b) || b.count - a.count || a.label.localeCompare(b.label));
  } else {
    // Variations: the ones with the most named sub-lines first (usually the main ones).
    node.children.sort((a, b) => b.count - a.count || a.main.moves.length - b.main.moves.length || a.label.localeCompare(b.label));
  }
  return node;
}

function buildTree(): TreeNode[] {
  const roots: TreeNode[] = FIRST_MOVES.map(({ move, label }) => ({
    id: label,
    label,
    fullName: label,
    entries: [],
    main: { eco: '', name: label, moves: move ? [move] : [], fen: START_FEN },
    isGroup: true,
    children: [],
    count: 0,
    tags: [],
    ownTags: [],
    side: 'white',
  }));
  const rootFor = (first: string) =>
    roots[FIRST_MOVES.findIndex((f) => f.move === first)] ?? roots[roots.length - 1];

  for (const op of openings) {
    let node = rootFor(op.moves[0]);
    const path = namePath(op.name);
    path.forEach((part, i) => {
      const fullName = i === 0 ? part : i === 1 && path[1].startsWith(path[0]) ? part : `${node.fullName}${i === 1 && !node.fullName.includes(':') ? ': ' : ', '}${part}`;
      let child = node.children.find((c) => c.label === part);
      if (!child) {
        child = {
          id: `${node.id}/${part}`,
          label: part,
          fullName,
          entries: [],
          main: op,
          isGroup: true,
          children: [],
          count: 0,
          tags: [],
          ownTags: [],
          side: 'white',
        };
        node.children.push(child);
      }
      node = child;
    });
    node.entries.push(op);
    node.isGroup = false;
  }

  for (const root of roots) {
    finish(root, 0);
    // The first-move node itself shows just the first move.
    const move = FIRST_MOVES.find((f) => f.label === root.label)!.move;
    if (move) {
      const c = new Chess();
      const m = c.move(move);
      root.main = { eco: '', name: root.label, moves: [move], fen: c.fen(), last: [m.from, m.to] };
    }
  }
  return roots;
}

type TagEntry = { side?: 'white' | 'black'; tags?: Tag[] };
const tagTable = tagData as unknown as Record<string, TagEntry>;

/** Fills in tags and side, from data/opening-tags.json plus a few name rules. */
function applyTags(node: TreeNode, parent: TreeNode | null, depth: number) {
  const entry = tagTable[node.fullName];
  const own = new Set<Tag>(entry?.tags ?? []);
  if (depth > 0) {
    if (/Countergambit|Counterattack|Counter-?Gambit/i.test(node.label)) own.add('counter-attack');
    // The Queen's Gambit isn't a real gambit (White gets the pawn back), so it's left out.
    if (/Gambit/i.test(node.label) && !/^Queen's Gambit/.test(node.label) && !/Declined$/.test(node.label)) own.add('gambit');
  }
  if (depth === 1 && !entry) {
    // Families nobody has tagged by hand: rare first moves are offbeat.
    if (parent && parent.label === 'Other first moves') own.add('offbeat');
  }
  let side: 'white' | 'black' = parent?.side ?? 'white';
  if (depth === 1) side = /Defen[cs]e|Countergambit|Indian(?! Attack)/.test(node.label) ? 'black' : 'white';
  if (/Countergambit|Counterattack/.test(node.label)) side = parent?.side === 'white' ? 'black' : side;
  if (entry?.side) side = entry.side;
  node.side = side;
  node.ownTags = [...own];
  // Inherit the parent's style tags only when the same side is choosing:
  // a White sideline inside a Black defense (e.g. the Alapin Sicilian) has its own character.
  const inherit = depth > 1 && parent!.side === side ? parent!.tags : [];
  node.tags = [...new Set([...inherit, ...own])];
  node.children.forEach((c) => applyTags(c, node, depth + 1));
}

export const tree: TreeNode[] = buildTree();
tree.forEach((root) => applyTags(root, null, 0));

/** Every node by id, for quick lookup. */
export const nodesById = new Map<string, TreeNode>();
(function index(nodes: TreeNode[]) {
  for (const n of nodes) {
    nodesById.set(n.id, n);
    index(n.children);
  }
})(tree);

/** Finds the library node for a full Lichess name (prefers the 1.e4/1.d4/... group of its main line). */
export function nodeByName(fullName: string): TreeNode | undefined {
  let found: TreeNode | undefined;
  for (const n of nodesById.values()) {
    if (n.fullName === fullName && (!found || n.count > found.count)) found = n;
  }
  return found;
}

/** The opening name for a position, ignoring move counters (so transpositions match). */
const byPosition = new Map<string, Opening>();
for (const op of [...openings].sort((a, b) => b.moves.length - a.moves.length)) {
  byPosition.set(op.fen.split(' ').slice(0, 4).join(' '), op);
}
export function openingAt(fen: string): Opening | undefined {
  return byPosition.get(fen.split(' ').slice(0, 4).join(' '));
}

/** The most recent named opening along a game (list of positions, oldest first). */
export function lastNamedOpening(history: string[]): { opening: Opening; isCurrent: boolean } | undefined {
  for (let i = history.length - 1; i >= 0; i--) {
    const op = openingAt(history[i]);
    if (op) return { opening: op, isCurrent: i === history.length - 1 };
  }
  return undefined;
}

/** Formats moves as "1.e4 e5 2.Nf3". */
export function formatMoves(moves: string[]): string {
  return moves.map((m, i) => (i % 2 === 0 ? `${i / 2 + 1}.${m}` : m)).join(' ');
}

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export interface Filters {
  tags: Tag[];
  /** Who plays the opening. */
  side: 'any' | 'white' | 'black';
  /** Course availability. */
  course: 'any' | 'white' | 'black';
  /** Only the player's favorite openings, or openings with a mastered course. */
  only: 'all' | 'favorites' | 'mastered';
}
export const NO_FILTERS: Filters = { tags: [], side: 'any', course: 'any', only: 'all' };
export const filtersActive = (f: Filters) =>
  f.tags.length > 0 || f.side !== 'any' || f.course !== 'any' || f.only !== 'all';

/** Does a node pass the filters? `courseSide` is the side of its course, if it has one. */
export function matchesFilters(
  node: TreeNode,
  f: Filters,
  courseSides: ('white' | 'black')[] = [],
  /** Is the node a favorite / mastered? Asked only when `f.only` needs it. */
  only?: (n: TreeNode) => boolean,
): boolean {
  if (f.side !== 'any' && node.side !== f.side) return false;
  if (f.only !== 'all' && only && !only(node)) return false;
  if ((f.course === 'white' || f.course === 'black') && !courseSides.includes(f.course)) return false;
  return f.tags.every((t) => node.tags.includes(t));
}

/**
 * Nodes matching the filters, listed at their highest matching level (a
 * family is listed instead of its 100 variations, which you can open).
 */
export function filterTree(
  f: Filters,
  courseSideOf: (n: TreeNode) => ('white' | 'black')[],
  only?: (n: TreeNode) => boolean,
  limit = 300,
): TreeNode[] {
  const out: TreeNode[] = [];
  const walk = (n: TreeNode, depth: number) => {
    if (depth > 0 && matchesFilters(n, f, courseSideOf(n), only)) {
      out.push(n);
      return;
    }
    n.children.forEach((c) => walk(c, depth + 1));
  };
  tree.forEach((r) => walk(r, 0));
  // One row per name (a family reached from several first moves appears once,
  // using its biggest branch), biggest first.
  const best = new Map<string, TreeNode>();
  for (const n of out) if (!best.has(n.fullName) || best.get(n.fullName)!.count < n.count) best.set(n.fullName, n);
  return [...best.values()].sort((a, b) => b.count - a.count).slice(0, limit);
}

/** Search by name (accents and case ignored) or ECO code like "C50". */
export function searchNodes(query: string, limit = 150): TreeNode[] {
  const q = fold(query.trim());
  if (!q) return [];
  const words = q.split(/\s+/);
  const isEco = /^[a-e]\d{0,2}$/.test(q);
  const results: TreeNode[] = [];
  for (const node of nodesById.values()) {
    if (node.isGroup && !node.children.length) continue;
    if (node.entries.length === 0) continue;
    const hit = isEco
      ? node.entries.some((e) => fold(e.eco).startsWith(q))
      : words.every((w) => fold(`${node.fullName} ${node.tags.map((t) => TAG_LABEL[t]).join(' ')}`).includes(w));
    if (hit) results.push(node);
  }
  // Bigger (more played, more sub-lines) openings first, then shorter lines.
  results.sort((a, b) => b.count - a.count || a.main.moves.length - b.main.moves.length || a.fullName.localeCompare(b.fullName));
  return results.slice(0, limit);
}

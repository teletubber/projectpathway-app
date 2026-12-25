// What the Analysis tab is showing, the lists of games, and finished reviews.
// The open game and lists live as long as the app is open; finished reviews
// are saved, so a game only has to be analyzed once.
import { useSyncExternalStore } from 'react';
import { lineFromSan } from '../board/gameTree';
import { addMistakes, getPuzzleProgress } from '../puzzles/puzzleStore';
import { fileStore } from '../settings/fileStore';
import type { PosEval } from './evals';
import type { Tag } from './explain';
import { fromChesscom, fromLichess, type Game, type Site } from './games';
import { buildReview, type Review } from './review';
import { evaluateGame } from './reviewEngine';

export const PAGE = 20;
const KEEP_REVIEWS = 40;

export interface GameList {
  username: string;
  games: Game[];
  more: boolean;
  /** Time (ms) of the oldest game received, also when it isn't shown. */
  oldest?: number;
  loading: boolean;
  error?: string;
}

interface SavedReview {
  game: Game;
  /** One text per position, to keep the file small: "cp 20 e2e4 e7e5", "mate -2 ...", "over white". */
  evals: string[];
  tags: Tag[];
  accuracy?: number;
}

interface State {
  mode: 'board' | 'games';
  lists: Partial<Record<Site, GameList>>;
  /** The game being analyzed or shown. */
  open: { game: Game; done: number; total: number; review?: Review; error?: boolean } | null;
}

let state: State = { mode: 'board', lists: {}, open: null };
const listeners = new Set<() => void>();
const set = (change: Partial<State>) => {
  state = { ...state, ...change };
  listeners.forEach((l) => l());
};
export const useAnalysis = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
export const setMode = (mode: State['mode']) => set({ mode });

// ---------- Saved reviews ----------

const pack = (e: PosEval) =>
  e.over ? `over ${e.over}` : `${e.mate !== undefined ? `mate ${e.mate}` : `cp ${e.cp ?? 0}`} ${e.pv.join(' ')}`.trim();
function unpack(text: string): PosEval {
  const [kind, value, ...pv] = text.split(' ');
  if (kind === 'over') return { pv: [], over: value as PosEval['over'] };
  return { [kind]: Number(value), pv };
}

const saved = fileStore<{ reviews: SavedReview[] }>('game-reviews', { reviews: [] }, (v) => {
  const list = (v as { reviews?: unknown } | null)?.reviews;
  if (!Array.isArray(list)) return null;
  return {
    reviews: (list as SavedReview[]).filter(
      (r) => r?.game?.id && Array.isArray(r.game.moves) && Array.isArray(r.tags) && Array.isArray(r.evals) && r.evals.length === r.game.moves.length + 1,
    ),
  };
});
export const useSavedReviews = () => saved.use().reviews;
const reviewOf = (r: SavedReview) => buildReview(r.game, r.evals.map(unpack));

/** Makes puzzles from games reviewed before there were puzzles, one at a time so the window doesn't freeze. */
export async function addSavedMistakes() {
  for (const r of saved.get().reviews) {
    if (getPuzzleProgress().games.includes(r.game.id)) continue;
    addMistakes(reviewOf(r));
    await new Promise((next) => setTimeout(next, 0));
  }
}

// ---------- Lists of games ----------

export const GAME_ERRORS: Record<string, string> = {
  'bad-name': "That doesn't look like a username. Use only the name, without spaces or a web address.",
  'no-player': "There's no player with that name. Check the spelling.",
  'too-many': 'The site asked for a short break. Wait a minute and try again.',
  offline: "Couldn't reach the site. Check your internet connection.",
  timeout: 'The site took too long to answer. Try again.',
  service: 'The site had a problem answering. Try again in a moment.',
};
export const gameError = (code: string) => GAME_ERRORS[code] ?? GAME_ERRORS.service;

const READ = { lichess: fromLichess, chesscom: fromChesscom };

/** Gets the newest games, or with `older` the next page. */
export async function loadGames(site: Site, username: string, older = false) {
  const api = window.pathway?.games;
  const now = state.lists[site];
  if (!api || (now?.loading && now.username === username)) return;
  const kept = now?.username === username ? now : undefined;
  const put = (list: GameList) => set({ lists: { ...state.lists, [site]: list } });
  const start: GameList = { games: [], more: false, ...kept, username, loading: true, error: undefined };
  put(start);
  const res = await api.list(site, username, { max: PAGE, before: older ? kept?.oldest : undefined });
  // Another account was connected meanwhile.
  if (state.lists[site]?.username !== username) return;
  if (res.error || !res.games) {
    put({ ...start, loading: false, error: res.error ?? 'service' });
    return;
  }
  const fresh = res.games.map((g) => READ[site](g, username)).filter((g) => g !== null);
  const dates = (res.games as { createdAt?: number; end_time?: number }[]).map((g) => g.createdAt ?? (g.end_time ?? 0) * 1000).filter(Boolean);
  const before = older ? start.games : [];
  put({
    username,
    games: [...before, ...fresh.filter((g) => !before.some((b) => b.id === g.id))],
    more: !!res.more,
    oldest: dates.length ? Math.min(...dates) : start.oldest,
    loading: false,
  });
}

// ---------- One game ----------

let stopCurrent: AbortController | null = null;

export async function openGame(game: Game) {
  stopCurrent?.abort();
  const stop = new AbortController();
  stopCurrent = stop;
  const total = game.moves.length + 1;
  const earlier = saved.get().reviews.find((r) => r.game.id === game.id);
  if (earlier) {
    const review = reviewOf(earlier);
    addMistakes(review);
    set({ mode: 'games', open: { game, done: total, total, review } });
    return;
  }
  set({ mode: 'games', open: { game, done: 0, total } });
  try {
    const line = lineFromSan(game.moves);
    const fens = [line.startFen, ...line.main.map((m) => m.fenAfter)];
    const evals = await evaluateGame(fens, (done) => {
      if (!stop.signal.aborted) set({ open: { game, done, total } });
    }, stop.signal);
    if (stop.signal.aborted) return;
    const review = buildReview(game, evals);
    const entry: SavedReview = { game, evals: evals.map(pack), tags: review.tags, accuracy: review.accuracy[game.me] };
    saved.set({ reviews: [entry, ...saved.get().reviews.filter((r) => r.game.id !== game.id)].slice(0, KEEP_REVIEWS) });
    addMistakes(review);
    set({ open: { game, done: total, total, review } });
  } catch (err) {
    if (stop.signal.aborted) return;
    console.error('Game review:', err);
    set({ open: { game, done: 0, total, error: true } });
  }
}

export function closeGame() {
  stopCurrent?.abort();
  stopCurrent = null;
  set({ open: null });
}

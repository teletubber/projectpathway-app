// The player's settings (the Settings tab).
import { fileStore } from './fileStore';

export type BoardTheme = 'brown' | 'gray' | 'green' | 'blue';

export const BOARD_THEMES: { id: BoardTheme; name: string; light: string; dark: string }[] = [
  { id: 'brown', name: 'Brown & White', light: '#f0d9b5', dark: '#b58863' },
  { id: 'gray', name: 'White & Gray', light: '#eeeeee', dark: '#9e9e9e' },
  { id: 'green', name: 'Green & White', light: '#eeeed2', dark: '#769656' },
  { id: 'blue', name: 'Evil Blue', light: '#f2f7fb', dark: '#8cb8dc' },
];

/** The player's rating on a site, as last read. */
export interface SavedRating {
  username: string;
  rating: number;
  /** "rapid", "blitz"... */
  kind: string;
  /** Rated games played at that speed. */
  games: number;
  at: number;
}

/** Playing against Stockfish. */
export interface PlaySettings {
  /** Stockfish matches the player's rating; otherwise it plays at `custom`. */
  match: boolean;
  custom: number;
  /** The player's rating when no account gives one, and which site's scale it is on. */
  own: number;
  scale: 'lichess' | 'chesscom';
  ratings: { lichess?: SavedRating; chesscom?: SavedRating };
}

export interface Settings {
  /** Show the practice streak in the top bar. */
  streak: boolean;
  boardTheme: BoardTheme;
  /** Mastered courses not practiced for 3 months get a dusty crown. */
  dustyCrowns: boolean;
  /** Favorite openings, by their full Lichess name. */
  favorites: string[];
  /** The player's usernames, to read their games. */
  accounts: { lichess?: string; chesscom?: string };
  play: PlaySettings;
}

const PLAY: PlaySettings = { match: true, custom: 1000, own: 800, scale: 'chesscom', ratings: {} };

const DEFAULTS: Settings = { streak: true, boardTheme: 'brown', dustyCrowns: true, favorites: [], accounts: {}, play: PLAY };

const store = fileStore<Settings>('settings', DEFAULTS, (v) => {
  if (!v || typeof v !== 'object') return null;
  const s = { ...DEFAULTS, ...(v as Partial<Settings>) };
  if (!BOARD_THEMES.some((t) => t.id === s.boardTheme)) s.boardTheme = DEFAULTS.boardTheme;
  s.streak = s.streak !== false;
  s.dustyCrowns = s.dustyCrowns !== false;
  s.favorites = Array.isArray(s.favorites) ? s.favorites.filter((f) => typeof f === 'string') : [];
  const names = s.accounts && typeof s.accounts === 'object' ? s.accounts : {};
  s.accounts = {};
  for (const site of ['lichess', 'chesscom'] as const) if (typeof names[site] === 'string') s.accounts[site] = names[site];
  const play = { ...PLAY, ...(s.play && typeof s.play === 'object' ? s.play : {}) };
  const ratings: PlaySettings['ratings'] = {};
  for (const site of ['lichess', 'chesscom'] as const) {
    const r = play.ratings?.[site];
    if (r && typeof r.username === 'string' && Number.isFinite(r.rating) && Number.isFinite(r.at)) ratings[site] = { ...r, games: Number(r.games) || 0, kind: String(r.kind ?? '') };
  }
  s.play = {
    match: play.match !== false,
    custom: Number.isFinite(play.custom) ? play.custom : PLAY.custom,
    own: Number.isFinite(play.own) ? play.own : PLAY.own,
    scale: play.scale === 'lichess' ? 'lichess' : 'chesscom',
    ratings,
  };
  return s;
});

export const useSettings = store.use;
export const getSettings = store.get;
export function updateSettings(change: Partial<Settings>) {
  store.set({ ...store.get(), ...change });
}

export function toggleFavorite(fullName: string) {
  const favs = store.get().favorites;
  updateSettings({ favorites: favs.includes(fullName) ? favs.filter((f) => f !== fullName) : [...favs, fullName] });
}

/** A checkerboard picture for the board's background, in the theme's colors. */
export function boardBackground(theme: BoardTheme): string {
  const t = BOARD_THEMES.find((x) => x.id === theme) ?? BOARD_THEMES[0];
  let squares = '';
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) if ((r + f) % 2) squares += `<rect x="${f}" y="${r}" width="1" height="1"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" shape-rendering="crispEdges"><rect width="8" height="8" fill="${t.light}"/><g fill="${t.dark}">${squares}</g></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

// The player's rating, for a Stockfish of the same strength: from their
// Lichess or Chess.com account, or the number they typed.
import type { Site } from '../analysis/games';
import { getSettings, updateSettings, type SavedRating, type Settings } from '../settings/settings';
import { clampElo } from './strength';

/** Ask the site again after this long. */
const FRESH_MS = 30 * 60 * 1000;

export interface Level {
  elo: number;
  scale: Site;
  /** The account the player's rating came from. */
  from?: SavedRating;
}

/** The saved rating of a connected account; not one from an account used before. */
function accountRating(s: Settings, site: Site): SavedRating | undefined {
  const r = s.play.ratings[site];
  return r && r.username === s.accounts[site] ? r : undefined;
}

/** The player's own rating. With both accounts, the one with the most games counts. */
export function myLevel(s: Settings): Level {
  const known = (['lichess', 'chesscom'] as const)
    .map((site) => ({ site, r: accountRating(s, site) }))
    .filter((x): x is { site: Site; r: SavedRating } => !!x.r)
    .sort((a, b) => b.r.games - a.r.games)[0];
  if (known) return { elo: clampElo(known.r.rating), scale: known.site, from: known.r };
  return { elo: clampElo(s.play.own), scale: s.play.scale };
}

/** Stockfish's rating with the current settings. */
export function stockfishLevel(s: Settings): Level {
  const mine = myLevel(s);
  return s.play.match ? mine : { elo: clampElo(s.play.custom), scale: mine.scale };
}

/** Reads the ratings of the connected accounts again. Says whether a site couldn't be reached. */
export async function refreshRatings(force = false): Promise<boolean> {
  const ask = window.pathway?.games?.rating;
  if (!ask) return true;
  let ok = true;
  for (const site of ['lichess', 'chesscom'] as const) {
    const username = getSettings().accounts[site];
    if (!username) continue;
    const known = accountRating(getSettings(), site);
    if (!force && known && Date.now() - known.at < FRESH_MS) continue;
    const res = await ask(site, username);
    if (res.error) ok = false;
    // No games there yet: nothing to match.
    if (res.error || !res.rating || getSettings().accounts[site] !== username) continue;
    const { play } = getSettings();
    updateSettings({ play: { ...play, ratings: { ...play.ratings, [site]: { username, rating: res.rating, kind: res.kind ?? '', games: res.games ?? 0, at: Date.now() } } } });
  }
  return ok;
}

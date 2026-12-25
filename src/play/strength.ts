// How strong Stockfish plays. Its own Elo limit starts at 1320, far above a
// beginner, so below LIMITER_FROM the app picks the move itself: Stockfish
// scores every legal move, and the app chooses among them the way real players
// of that rating do. The numbers below were fitted to 3,200 moves from rapid
// games on Lichess (November 2026) by players rated 600 to 2200: how much their
// moves lose on average, how often they blunder and how often they find the
// best move. See "Playing against Stockfish" in BRIEF.md.
import { SITE_NAME, type Site } from '../analysis/games';

export const MIN_ELO = 200;
export const MAX_ELO = 3000;
export const clampElo = (n: number) => Math.max(MIN_ELO, Math.min(MAX_ELO, Math.round(n)));
export const scaleName = (s: Site) => SITE_NAME[s];

/** Chess.com rapid and Lichess rapid ratings of the same players (from a survey of about 20,000 with both). */
const CHESSCOM_TO_LICHESS = [
  [815, 1290], [995, 1425], [1170, 1555], [1340, 1680], [1500, 1795], [1655, 1905],
  [1800, 2015], [1935, 2115], [2110, 2260], [2300, 2445], [2430, 2615],
];

/** The rating on Lichess of a player with this rating. The strengths below use Lichess's scale. */
export function toLichess(elo: number, scale: Site): number {
  if (scale === 'lichess') return elo;
  const t = CHESSCOM_TO_LICHESS;
  // Outside the table, carry on along its first or last part.
  let i = t.findIndex(([c]) => c >= elo);
  if (i === -1) i = t.length - 1;
  i = Math.max(1, i);
  const [[c0, l0], [c1, l1]] = [t[i - 1], t[i]];
  return Math.round(l0 + ((elo - c0) * (l1 - l0)) / (c1 - c0));
}

/** From this Lichess rating on, Stockfish's own limiter plays like real players do. */
export const LIMITER_FROM = 2000;
export const limiterElo = (level: number) => Math.max(1320, Math.min(3190, Math.round(level)));

/** One legal move with Stockfish's scores for the side to move: a first glance (depth 1) and a deeper look. */
export interface Candidate {
  uci: string;
  glance: Score;
  deep: Score;
}
export interface Score {
  cp?: number;
  mate?: number;
}

/**
 * How good a score is: winning chances from 0 to 100, a little beyond that for
 * mates and big material, so a winning bot still makes progress.
 */
export function worth(s: Score): number {
  if (s.mate !== undefined) return s.mate > 0 ? 110 + 20 / s.mate : -10 + 20 / Math.min(-1, s.mate);
  const cp = s.cp ?? 0;
  const capped = Math.max(-1000, Math.min(1000, cp));
  return 100 / (1 + Math.exp(-0.00368208 * capped)) + Math.max(-2500, Math.min(2500, cp)) / 250;
}

/** Part of the judgment that comes from the deeper look; the rest is the first glance. */
const DEEP_PART = 0.3;
/** A careless move is chosen this loosely. */
const CARELESS_SPREAD = 20;

/** How loosely a player of this Lichess rating chooses, and how often they are careless. */
export function habits(level: number) {
  const x = (level - 600) / 1600;
  return { spread: 6.1 * (1.7 / 6.1) ** x, careless: Math.min(0.7, 0.54 * (0.078 / 0.54) ** x) };
}

/** The chance of each move, in the order of the candidates. */
export function moveChances(moves: Candidate[], level: number, repeats: (uci: string) => boolean = () => false): number[] {
  const { spread, careless } = habits(level);
  const best = Math.max(...moves.map((m) => worth(m.deep)));
  const scores = moves.map((m) => {
    const s = DEEP_PART * worth(m.deep) + (1 - DEEP_PART) * worth(m.glance);
    // Nobody who is ahead wants to repeat the position.
    return best > 60 && repeats(m.uci) ? s - 15 : s;
  });
  const top = Math.max(...scores);
  const share = (width: number) => {
    const each = scores.map((s) => Math.exp((s - top) / width));
    const sum = each.reduce((a, b) => a + b, 0);
    return each.map((e) => e / sum);
  };
  const normal = share(spread);
  const loose = share(CARELESS_SPREAD);
  return normal.map((n, i) => (1 - careless) * n + careless * loose[i]);
}

/** Picks one of the items by weight. `random` is from 0 up to 1. */
export function pickWeighted<T>(items: T[], weights: number[], random: number): T {
  let left = random * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < items.length; i++) {
    left -= weights[i];
    if (left < 0) return items[i];
  }
  return items[items.length - 1];
}

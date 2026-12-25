// How often each move is played at the player's level: odds.txt, made by
// tools/build-odds.mts from public Lichess games (CC0). Read when it is first
// needed, so the app starts as fast as before.
import { useEffect, useState } from 'react';

export interface Replies {
  /** Games that reached the position. */
  total: number;
  moves: Map<string, number>;
}
/** By position (the first four parts of a FEN). */
export type Odds = Map<string, Replies>;

/** One position per line: position|games|move count move count... */
export function parseOdds(text: string): Odds {
  const odds: Odds = new Map();
  for (const row of text.split('\n')) {
    if (!row) continue;
    const [position, total, list] = row.split('|');
    const words = list ? list.split(' ') : [];
    const moves = new Map<string, number>();
    for (let i = 0; i + 1 < words.length; i += 2) moves.set(words[i], Number(words[i + 1]));
    odds.set(position, { total: Number(total), moves });
  }
  return odds;
}

let loaded: Odds | null = null;
let loading: Promise<Odds> | null = null;
const load = () => (loading ??= import('./odds.txt?raw').then((m) => (loaded = parseOdds(m.default))));

/** Null until the file has been read. */
export function useOdds(): Odds | null {
  const [odds, setOdds] = useState(loaded);
  useEffect(() => {
    if (odds) return;
    let here = true;
    load().then((o) => here && setOdds(o));
    return () => {
      here = false;
    };
  }, [odds]);
  return odds;
}

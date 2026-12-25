// Reads a player's public games from Lichess and Chess.com. Both sites let
// anyone read public games by username, so no password or sign-in is needed.
// It runs in the main process because the page itself has no internet access.
const LICHESS = 'https://lichess.org';
const CHESSCOM = 'https://api.chess.com';
const TIMEOUT_MS = 30000;
/** Both sites ask programs to say what they are. No personal details. */
const USER_AGENT = 'chess-study-desktop-app/1.0';
/** Usernames on both sites: letters, digits, _ and -. Also keeps the web address safe. */
const USERNAME = /^[A-Za-z0-9_-]{2,30}$/;
/** Lichess asks for a full minute's rest after "too many requests". */
const REST_MS = 60000;
/** How many of Chess.com's monthly lists to open for one page of games. */
const MAX_MONTHS = 6;

class GamesError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

/** Fewer rated games than this say little about someone's level. */
const ENOUGH_GAMES = 10;

/** The rating that says most about a player: rapid if they play it enough, then blitz, and so on. */
function bestRating(list) {
  const known = list.filter((r) => Number.isFinite(r.rating) && r.games > 0);
  return known.find((r) => r.games >= ENOUGH_GAMES && !r.unsure) ?? known.sort((a, b) => b.games - a.games)[0] ?? {};
}

function createGames({ fetch, lichess = LICHESS, chesscom = CHESSCOM }) {
  const restUntil = { lichess: 0, chesscom: 0 };
  // Both sites ask for one request at a time.
  let queue = Promise.resolve();
  const inTurn = (work) => {
    const next = queue.catch(() => {}).then(work);
    queue = next;
    return next;
  };

  async function get(site, url, accept) {
    if (restUntil[site] > Date.now()) throw new GamesError('too-many');
    let res;
    let text;
    try {
      res = await fetch(url, {
        headers: { accept, 'user-agent': USER_AGENT },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      text = await res.text();
    } catch (err) {
      throw new GamesError(err.name === 'AbortError' || err.name === 'TimeoutError' ? 'timeout' : 'offline');
    }
    if (res.status === 404 || res.status === 410) throw new GamesError('no-player');
    if (res.status === 429) {
      restUntil[site] = Date.now() + REST_MS;
      throw new GamesError('too-many');
    }
    if (!res.ok) {
      console.error('Games request refused:', site, res.status, text.slice(0, 300));
      throw new GamesError('service');
    }
    return text;
  }

  function parse(text) {
    try {
      return JSON.parse(text);
    } catch {
      throw new GamesError('service');
    }
  }
  const getJson = async (site, url) => parse(await get(site, url, 'application/json'));

  function checkName(username) {
    const name = String(username ?? '').trim();
    if (!USERNAME.test(name)) throw new GamesError('bad-name');
    return name;
  }

  const sites = {
    lichess: {
      async player(name) {
        const p = await getJson('lichess', `${lichess}/api/user/${name}`);
        if (!p.id || p.disabled) throw new GamesError('no-player');
        return p.username ?? p.id;
      },
      async rating(name) {
        const { perfs = {} } = await getJson('lichess', `${lichess}/api/user/${name}`);
        return bestRating(['rapid', 'blitz', 'classical', 'bullet'].map((kind) => ({ kind, rating: perfs[kind]?.rating, games: perfs[kind]?.games ?? 0, unsure: !!perfs[kind]?.prov })));
      },
      async games(name, max, before) {
        const query = new URLSearchParams({ max: String(max), moves: 'true', opening: 'true', clocks: 'true', evals: 'false', finished: 'true' });
        if (before) query.set('until', String(before - 1));
        const text = await get('lichess', `${lichess}/api/games/user/${name}?${query}`, 'application/x-ndjson');
        const games = text.split('\n').filter((l) => l.trim()).map(parse);
        return { games, more: games.length === max };
      },
    },
    chesscom: {
      async player(name) {
        const p = await getJson('chesscom', `${chesscom}/pub/player/${name.toLowerCase()}`);
        if (!p.username || /^closed/.test(p.status ?? '')) throw new GamesError('no-player');
        // "username" is lower case; the web address has the player's own spelling.
        const spelled = String(p.url ?? '').split('/').pop();
        return spelled.toLowerCase() === p.username.toLowerCase() ? spelled : p.username;
      },
      async rating(name) {
        const stats = await getJson('chesscom', `${chesscom}/pub/player/${name.toLowerCase()}/stats`);
        return bestRating(['rapid', 'blitz', 'daily', 'bullet'].map((kind) => {
          const { last, record = {} } = stats[`chess_${kind}`] ?? {};
          return { kind, rating: last?.rating, games: (record.win ?? 0) + (record.loss ?? 0) + (record.draw ?? 0) };
        }));
      },
      async games(name, max, before) {
        const user = name.toLowerCase();
        const { archives = [] } = await getJson('chesscom', `${chesscom}/pub/player/${user}/games/archives`);
        const months = archives
          .map((a) => /\/(\d{4})\/(\d{2})$/.exec(a))
          .filter(Boolean)
          .map(([, year, month]) => ({ year, month }))
          .filter(({ year, month }) => !before || Date.UTC(Number(year), Number(month) - 1) < before)
          .reverse();
        const games = [];
        let opened = 0;
        for (const { year, month } of months) {
          if (games.length >= max || opened >= MAX_MONTHS) break;
          opened++;
          const list = (await getJson('chesscom', `${chesscom}/pub/player/${user}/games/${year}/${month}`)).games ?? [];
          games.push(...list.filter((g) => !before || g.end_time * 1000 < before).sort((a, b) => b.end_time - a.end_time));
        }
        return { games: games.slice(0, max), more: games.length > max || opened < months.length };
      },
    },
  };

  const siteOf = (site) => {
    if (!Object.hasOwn(sites, site)) throw new GamesError('service');
    return sites[site];
  };

  return {
    /** Checks that a player exists. Gives back the name as the site spells it. */
    player: (site, username) => inTurn(async () => ({ username: await siteOf(site).player(checkName(username)) })),
    /** The player's rating: { rating, kind, games }, or an empty object when they have no rated games. */
    rating: (site, username) =>
      inTurn(async () => {
        const { rating, kind, games } = await siteOf(site).rating(checkName(username));
        return rating === undefined ? {} : { rating, kind, games };
      }),
    /** The newest games, as the site sends them; `before` (a time in ms) gets older ones. */
    games: (site, username, { max = 20, before } = {}) =>
      inTurn(async () => {
        const count = Math.max(1, Math.min(50, Math.floor(Number(max)) || 20));
        return siteOf(site).games(checkName(username), count, Number(before) || undefined);
      }),
  };
}

module.exports = { createGames, GamesError };

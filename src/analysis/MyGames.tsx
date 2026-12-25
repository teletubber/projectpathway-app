import { useEffect, useState } from 'react';
import { lineFromSan } from '../board/gameTree';
import { lastNamedOpening } from '../library/openings';
import { openSettings } from '../settings/openSettings';
import { useSettings } from '../settings/settings';
import { gameError, loadGames, openGame, useAnalysis, useSavedReviews } from './analysisStore';
import { fromPgn, outcome, SITE_NAME, type Game, type Side, type Site } from './games';
import { commonMistake } from './review';

const openingNames = new WeakMap<Game, string>();
function openingOf(game: Game): string {
  let name = openingNames.get(game);
  if (name === undefined) {
    const line = lineFromSan(game.moves.slice(0, 24));
    name = lastNamedOpening([line.startFen, ...line.main.map((m) => m.fenAfter)])?.opening.name ?? '';
    openingNames.set(game, name);
  }
  return name;
}

const RESULT = { won: 'Won', lost: 'Lost', drew: 'Drew' };

function GameRow({ game, accuracy }: { game: Game; accuracy?: number }) {
  const foe = game[game.me === 'white' ? 'black' : 'white'];
  const result = outcome(game);
  const details = [
    game.date && new Date(game.date).toLocaleDateString(undefined, { dateStyle: 'medium' }),
    [game.speed && game.speed[0].toUpperCase() + game.speed.slice(1), game.clock].filter(Boolean).join(' '),
    `${Math.ceil(game.moves.length / 2)} moves`,
  ].filter(Boolean);
  return (
    <div className="practice-row game-row">
      <span className={`result ${result ?? ''}`}>{result ? RESULT[result] : '–'}</span>
      <div className="practice-row-main">
        <div className="practice-row-title">
          <span className={`side-pill ${game.me}`}>{game.me === 'white' ? 'White' : 'Black'}</span>{' '}
          vs {foe.name}{foe.rating ? <span className="muted"> ({foe.rating})</span> : null}
        </div>
        <div className="muted small">{[openingOf(game), ...details].filter(Boolean).join(' · ')}</div>
      </div>
      {accuracy !== undefined && <span className="muted small">Accuracy {accuracy}%</span>}
      {accuracy !== undefined
        ? <button onClick={() => void openGame(game)}>See the review</button>
        : <button className="primary" onClick={() => void openGame(game)}>Analyze</button>}
    </div>
  );
}

function PasteGame() {
  const [text, setText] = useState('');
  const [side, setSide] = useState<Side>('white');
  const [error, setError] = useState(false);
  return (
    <details className="paste-game">
      <summary>Paste a game instead</summary>
      <p className="muted small">Copy a game's PGN (the text with its moves) from anywhere and paste it here.</p>
      <textarea rows={5} value={text} onChange={(e) => { setText(e.target.value); setError(false); }} placeholder="1. e4 e5 2. Nf3 Nc6 …" aria-label="Game to analyze" />
      <div className="paste-actions">
        <span>I played</span>
        <div className="segmented">
          {(['white', 'black'] as const).map((s) => (
            <button key={s} className={side === s ? 'on' : ''} aria-pressed={side === s} onClick={() => setSide(s)}>{s === 'white' ? 'White' : 'Black'}</button>
          ))}
        </div>
        <button
          className="primary"
          disabled={!text.trim()}
          onClick={() => {
            const game = fromPgn(text, side);
            if (game) void openGame(game);
            else setError(true);
          }}
        >
          Analyze
        </button>
      </div>
      {error && <p className="chat-error">These moves couldn't be read. The game has to start from the normal starting position.</p>}
    </details>
  );
}

/** Which list was open last. */
let lastSource: Site | 'reviewed' | null = null;

export default function MyGames() {
  const { accounts } = useSettings();
  const { lists } = useAnalysis();
  const reviews = useSavedReviews();
  const connected = (['lichess', 'chesscom'] as const).filter((s) => accounts[s]);
  const sources: (Site | 'reviewed')[] = [...connected, ...(reviews.length ? ['reviewed' as const] : [])];
  const [chosen, choose] = useState(lastSource);
  const source = chosen && sources.includes(chosen) ? chosen : sources[0];
  const username = source && source !== 'reviewed' ? accounts[source] : undefined;
  const list = source && source !== 'reviewed' && lists[source]?.username === username ? lists[source] : undefined;

  useEffect(() => {
    if (source && source !== 'reviewed' && username && !list) void loadGames(source, username);
  }, [source, username, list]);

  const accuracyOf = (g: Game) => reviews.find((r) => r.game.id === g.id)?.accuracy;
  const habit = commonMistake(reviews.slice(0, 20));
  const games = source === 'reviewed' ? reviews.map((r) => r.game) : (list?.games ?? []);

  return (
    <div className="my-games">
      {connected.length === 0 && (
        <div className="practice-row all-row">
          <div className="practice-row-main">
            <div className="practice-row-title">Connect Lichess or Chess.com</div>
            <div className="muted small">Add your username in Settings and your latest games appear here.</div>
          </div>
          <button className="primary" onClick={openSettings}>Open Settings</button>
        </div>
      )}
      {habit && (
        <div className="move-card habit">
          <strong>Your most common mistake is {habit.name}.</strong> It happened {habit.count} times in {habit.games} of your last {Math.min(20, reviews.length)} reviewed games. {habit.advice}
        </div>
      )}
      {sources.length > 0 && (
        <div className="games-bar">
          <div className="segmented">
            {sources.map((s) => (
              <button key={s} className={source === s ? 'on' : ''} aria-pressed={source === s} onClick={() => { lastSource = s; choose(s); }}>
                {s === 'reviewed' ? 'Reviewed' : SITE_NAME[s]}
              </button>
            ))}
          </div>
          {username && source !== 'reviewed' && (
            <>
              <span className="muted small">{username}</span>
              <button className="link" disabled={list?.loading} onClick={() => void loadGames(source as Site, username)}>Check for new games</button>
            </>
          )}
        </div>
      )}
      {list?.error && <p className="chat-error">{gameError(list.error)}</p>}
      {games.map((g) => <GameRow key={g.id} game={g} accuracy={accuracyOf(g)} />)}
      {list && !list.loading && !list.error && games.length === 0 && <p className="muted">No standard chess games found on this account yet.</p>}
      {list?.loading && <p className="muted">Getting your games…</p>}
      {list?.more && !list.loading && username && (
        <button className="link" onClick={() => void loadGames(source as Site, username, true)}>Show older games</button>
      )}
      <PasteGame />
    </div>
  );
}

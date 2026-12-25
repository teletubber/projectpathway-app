import { useEffect, useMemo, useState } from 'react';
import { openGame, useSavedReviews } from '../analysis/analysisStore';
import { SITE_NAME, type Side, type Site } from '../analysis/games';
import MiniBoard from '../board/MiniBoard';
import { isOpeningCourse } from '../courses/sections';
import { useAllCourses } from '../custom/customCourses';
import { formatMoves, nodeByName, searchNodes, type TreeNode } from '../library/openings';
import { useProgress } from '../practice/progress';
import { openSettings } from '../settings/openSettings';
import { getSettings, updateSettings, useSettings, type PlaySettings } from '../settings/settings';
import PlayBoard from './PlayBoard';
import { dropGame, ownMoves, startGame, toGame, usePlayGame, worthReviewing, type PlayGame } from './playStore';
import { myLevel, refreshRatings, stockfishLevel } from './rating';
import { clampElo, MAX_ELO, MIN_ELO } from './strength';

type SideChoice = Side | 'random';
const SIDES: { id: SideChoice; name: string }[] = [
  { id: 'white', name: 'White' },
  { id: 'black', name: 'Black' },
  { id: 'random', name: 'Random' },
];
const SIDE_KEY = 'pathway.playSide';
const SUGGESTIONS = 8;

const setPlay = (change: Partial<PlaySettings>) => updateSettings({ play: { ...getSettings().play, ...change } });
/** A game can start from any opening that doesn't already end in checkmate. */
const playable = (n: TreeNode) => !n.main.moves[n.main.moves.length - 1]?.endsWith('#');

/** A number that may be half-typed; only sensible values are passed on. */
function EloInput({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      className="elo-input"
      type="number"
      min={MIN_ELO}
      max={MAX_ELO}
      step={50}
      aria-label={label}
      value={draft ?? value}
      onChange={(e) => {
        setDraft(e.target.value);
        const n = Number(e.target.value);
        if (e.target.value && n >= MIN_ELO && n <= MAX_ELO) onChange(Math.round(n));
      }}
      onBlur={() => {
        if (draft && Number.isFinite(Number(draft))) onChange(clampElo(Number(draft)));
        setDraft(null);
      }}
    />
  );
}

function OpeningPicker({ chosen, onChoose }: { chosen: TreeNode | null; onChoose: (n: TreeNode | null) => void }) {
  const [query, setQuery] = useState('');
  const { favorites } = useSettings();
  const progress = useProgress();
  const courses = useAllCourses();
  const found = useMemo(() => (query.trim() ? searchNodes(query, 30).filter(playable).slice(0, 12) : []), [query]);
  const suggested = useMemo(() => {
    const studied = courses
      .filter((c) => progress.courses[c.id] && isOpeningCourse(c))
      .sort((a, b) => (progress.courses[b.id].lastStudied ?? '').localeCompare(progress.courses[a.id].lastStudied ?? ''))
      .map((c) => c.opening);
    return [...new Set([...favorites, ...studied])].slice(0, SUGGESTIONS * 2).map(nodeByName).filter((n): n is TreeNode => !!n && playable(n)).slice(0, SUGGESTIONS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [favorites, courses]);

  if (chosen) {
    return (
      <div className="play-opening">
        <MiniBoard fen={chosen.main.fen} lastMove={chosen.main.last} size={96} />
        <div className="practice-row-main">
          <div className="practice-row-title">{chosen.fullName}</div>
          <div className="small muted">{formatMoves(chosen.main.moves)}</div>
          <button className="link" onClick={() => onChoose(null)}>Choose another opening</button>
        </div>
      </div>
    );
  }
  return (
    <>
      <input className="search play-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search openings, e.g. Italian or Sicilian" aria-label="Search openings" />
      {query.trim() ? (
        <div className="play-results">
          {found.map((n) => (
            <button key={n.id} className="play-result" onClick={() => { onChoose(n); setQuery(''); }}>
              <span>{n.fullName}</span>
              <span className="small muted">{formatMoves(n.main.moves)}</span>
            </button>
          ))}
          {found.length === 0 && <p className="muted small">No opening with that name.</p>}
        </div>
      ) : (
        <>
          {suggested.length > 0 && (
            <div className="chips">
              {suggested.map((n) => <button key={n.id} className="chip" onClick={() => onChoose(n)}>{n.fullName}</button>)}
            </div>
          )}
          <p className="small muted play-note">Pick none to start from the first move.</p>
        </>
      )}
    </>
  );
}

function LevelPicker({ offline }: { offline: boolean }) {
  const settings = useSettings();
  const { play, accounts } = settings;
  const mine = myLevel(settings);
  const connected = !!(accounts.lichess || accounts.chesscom);
  const scaleSwitch = (
    <span className="segmented">
      {(['chesscom', 'lichess'] as Site[]).map((s) => (
        <button key={s} className={play.scale === s ? 'on' : ''} aria-pressed={play.scale === s} onClick={() => setPlay({ scale: s })}>{SITE_NAME[s]}</button>
      ))}
    </span>
  );
  return (
    <>
      <div className="segmented play-switch" role="group" aria-label="Stockfish's rating">
        <button className={play.match ? 'on' : ''} aria-pressed={play.match} onClick={() => setPlay({ match: true })}>Match my rating</button>
        <button className={play.match ? '' : 'on'} aria-pressed={!play.match} onClick={() => setPlay({ match: false })}>Custom Elo</button>
      </div>
      {play.match ? (
        mine.from ? (
          <p className="play-note">Stockfish plays at <strong>{mine.elo}</strong>, your {SITE_NAME[mine.scale]} {mine.from.kind} rating.</p>
        ) : (
          <>
            <div className="play-level-row">
              <span>My rating</span>
              <EloInput value={play.own} onChange={(own) => setPlay({ own })} label="My rating" />
              <span className="muted">on</span>
              {scaleSwitch}
            </div>
            <p className="small muted play-note">
              {!connected ? (
                <>Or <button className="link inline" onClick={openSettings}>connect Lichess or Chess.com</button> and it follows your real rating.</>
              ) : offline ? "Couldn't read your rating from your account just now, so this number is used." : 'Your account has no rated games yet, so this number is used.'}
            </p>
          </>
        )
      ) : (
        <>
          <div className="play-level-row">
            <input type="range" min={MIN_ELO} max={MAX_ELO} step={50} value={play.custom} aria-label="Stockfish's Elo slider" onChange={(e) => setPlay({ custom: Number(e.target.value) })} />
            <EloInput value={play.custom} onChange={(custom) => setPlay({ custom })} label="Stockfish's Elo" />
            {mine.from ? <span className="muted">on {SITE_NAME[mine.scale]}</span> : <><span className="muted">on</span>{scaleSwitch}</>}
          </div>
          <p className="small muted play-note">Your own rating is {mine.elo}. The same number means a stronger player on Chess.com than on Lichess.</p>
        </>
      )}
    </>
  );
}

function LastGame({ game, onOpen, onAnalysis }: { game: PlayGame; onOpen: () => void; onAnalysis: () => void }) {
  const reviewed = useSavedReviews().some((r) => r.game.id === game.id);
  if (game.result && (reviewed || !worthReviewing(game))) return null;
  const against = `Stockfish (${game.elo})`;
  return (
    <div className="practice-row">
      <div className="practice-row-main">
        <div className="practice-row-title">{game.result ? `Your last game against ${against} hasn't been analyzed` : `You have a game going against ${against}`}</div>
        <div className="small muted">
          {[game.opening, `you play ${game.side === 'white' ? 'White' : 'Black'}`, `${ownMoves(game)} of your moves played`].filter(Boolean).join(' · ')}
        </div>
      </div>
      {game.result ? (
        <button onClick={() => { void openGame(toGame(game)); onAnalysis(); }}>Analyze it</button>
      ) : (
        <>
          <button onClick={dropGame} title="Throw this game away">Drop it</button>
          <button className="primary" onClick={onOpen}>Continue</button>
        </>
      )}
    </div>
  );
}

/** Playing a whole game against Stockfish: the setup, then the board. */
export default function PlayScreen({ onBack, onAnalysis }: { onBack: () => void; onAnalysis: () => void }) {
  const settings = useSettings();
  const game = usePlayGame();
  const [playing, setPlaying] = useState(false);
  const [opening, setOpening] = useState<TreeNode | null>(null);
  const [side, setSide] = useState<SideChoice>(() => SIDES.find((s) => s.id === localStorage.getItem(SIDE_KEY))?.id ?? 'random');
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    let here = true;
    void refreshRatings().then((ok) => { if (here) setOffline(!ok); });
    return () => { here = false; };
  }, [settings.accounts.lichess, settings.accounts.chesscom]);

  if (playing && game) {
    return (
      <div className="screen practice-screen">
        <PlayBoard key={game.id} game={game} onLeave={() => setPlaying(false)} onAnalysis={onAnalysis} />
      </div>
    );
  }

  const level = stockfishLevel(settings);
  const chooseSide = (s: SideChoice) => {
    setSide(s);
    localStorage.setItem(SIDE_KEY, s);
  };
  const start = () => {
    const mine = myLevel(settings);
    startGame({
      side: side === 'random' ? (Math.random() < 0.5 ? 'white' : 'black') : side,
      opening: opening?.fullName,
      moves: opening ? [...opening.main.moves] : [],
      elo: level.elo,
      scale: level.scale,
      rating: mine.elo,
    });
    setPlaying(true);
  };

  return (
    <div className="screen practice-picker play-lobby">
      <button className="link dojo-back" onClick={onBack}>← Practice</button>
      <h2>Play Stockfish</h2>
      <p className="muted">A whole game, with no hints and no evaluation. Afterward Analysis shows what went right and wrong, and your mistakes become puzzles.</p>
      {game && <LastGame game={game} onOpen={() => setPlaying(true)} onAnalysis={onAnalysis} />}
      <section className="play-setup">
        <h3>Opening</h3>
        <OpeningPicker chosen={opening} onChoose={(n) => { setOpening(n); if (n) setSide(n.side); }} />
        <h3>You play</h3>
        <div className="segmented play-switch" role="group" aria-label="You play">
          {SIDES.map((s) => (
            <button key={s.id} className={side === s.id ? 'on' : ''} aria-pressed={side === s.id} onClick={() => chooseSide(s.id)}>{s.name}</button>
          ))}
        </div>
        <h3>Stockfish's rating</h3>
        <LevelPicker offline={offline} />
        <button className="primary big" onClick={start}>Play against Stockfish ({level.elo})</button>
        {game && !game.result && <p className="small muted play-note">Starting a new game drops the one you have going.</p>}
      </section>
    </div>
  );
}

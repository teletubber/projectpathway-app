import { useState } from 'react';
import { getSettings, updateSettings, useSettings } from '../settings/settings';
import { gameError } from './analysisStore';
import { SITE_NAME, type Site } from './games';

function Account({ site }: { site: Site }) {
  const username = useSettings().accounts[site];
  const [draft, setDraft] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');

  const connect = async () => {
    setWorking(true);
    setError('');
    const res = await window.pathway!.games!.player(site, draft);
    setWorking(false);
    if (res.error || !res.username) {
      setError(gameError(res.error ?? 'service'));
      return;
    }
    updateSettings({ accounts: { ...getSettings().accounts, [site]: res.username } });
    setDraft('');
  };
  const disconnect = () => {
    const accounts = { ...getSettings().accounts };
    delete accounts[site];
    updateSettings({ accounts });
  };

  if (username) {
    return (
      <div className="account-row">
        <span className="account-site">{SITE_NAME[site]}</span>
        <span className="account-name">✓ Connected as <strong>{username}</strong></span>
        <button onClick={disconnect}>Disconnect</button>
      </div>
    );
  }
  return (
    <div>
      <form
        className="account-row key-form"
        onSubmit={(e) => {
          e.preventDefault();
          void connect();
        }}
      >
        <span className="account-site">{SITE_NAME[site]}</span>
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={`Your ${SITE_NAME[site]} username`} aria-label={`${SITE_NAME[site]} username`} autoComplete="off" spellCheck={false} />
        <button type="submit" className="primary" disabled={!draft.trim() || working}>{working ? 'Checking…' : 'Connect'}</button>
      </form>
      {error && <p className="chat-error account-error">{error}</p>}
    </div>
  );
}

/** The Settings section that links the player's Lichess and Chess.com accounts. */
export default function AccountSettings() {
  if (!window.pathway?.games) return null;
  return (
    <section className="settings-section account-settings">
      <h3>Your chess accounts</h3>
      <p>Connect your accounts to analyze your games in the Analysis tab.</p>
      <Account site="lichess" />
      <Account site="chesscom" />
      <p className="muted small">
        Only your username is needed, never a password: both sites let anyone read public games. The app can't play, post
        or change anything on your account.
      </p>
    </section>
  );
}

import { useEffect, useState } from 'react';
import { errorText, refreshKey, useHasKey } from './coachStore';

/** The coach's part of the Settings tab: getting, saving and removing the free key. */
export default function CoachSettings() {
  const coach = window.pathway?.coach;
  const hasKey = useHasKey();
  const [key, setKey] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    void refreshKey();
  }, []);

  if (!coach) return null;

  const save = async () => {
    setWorking(true);
    setError('');
    const res = await coach.setKey(key);
    setWorking(false);
    if (res.error) setError(errorText(res.error));
    else setKey('');
    await refreshKey();
  };
  const remove = async () => {
    await coach.removeKey();
    await refreshKey();
  };

  return (
    <section className="settings-section coach-settings">
      <h3>Chess coach</h3>
      {hasKey ? (
        <>
          <p>✓ The coach is ready. Open any course line, Practice or the Analysis board and choose <strong>Ask the coach</strong>.</p>
          <button onClick={remove}>Remove my key</button>
        </>
      ) : (
        <>
          <p>The coach uses Google's Gemini on its free plan, with a key from your own Google account:</p>
          <ol>
            <li><button className="link" onClick={() => void coach.openKeyPage()}>Open Google AI Studio</button> and sign in with Google.</li>
            <li>Choose <strong>Create API key</strong>, then copy the key.</li>
            <li>Paste it here and press Save.</li>
          </ol>
          <form
            className="key-form"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Paste your key" aria-label="Google key" autoComplete="off" />
            <button type="submit" className="primary" disabled={!key.trim() || working}>{working ? 'Checking…' : 'Save'}</button>
          </form>
          {error && <p className="chat-error">{error}</p>}
        </>
      )}
      <p className="muted small">
        It stays free as long as you don't set up billing in Google AI Studio; when the free questions run out, the
        coach just waits. Google requires you to be 18 or older, and on the free plan it can read and use what is sent:
        your questions, the position and the course notes. Don't type anything personal. The key is stored encrypted on
        this PC.
      </p>
    </section>
  );
}

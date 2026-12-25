import { APP_PAGE, LICENSE_TEXTS, openPage, PARTS } from './licenses';

/** The Settings section that says where the app's code is and whose work it uses. */
export default function AboutSettings() {
  return (
    <section className="settings-section about-settings">
      <h3>About and licenses</h3>
      <p>
        ProjectPathway{window.pathway ? ` ${window.pathway.versions.app}` : ''} is free software under the GNU General
        Public License, version 3. You may use, share and change it. It comes with no warranty.
      </p>
      <p>
        <button className="link inline" onClick={() => openPage(APP_PAGE)}>Get new versions and the app's code</button>
      </p>
      <p>It is built with the work of others:</p>
      <ul className="parts">
        {PARTS.map((p) => (
          <li key={p.name}>
            <button className="link inline" onClick={() => openPage(p.url)}>{p.name}</button>
            <span className="muted small"> · {p.license}</span>
            <span className="muted small block">{p.use}.</span>
          </li>
        ))}
      </ul>
      {LICENSE_TEXTS.map((l) => (
        <details key={l.title}>
          <summary>{l.title}</summary>
          <pre className="license-text">{l.text}</pre>
        </details>
      ))}
    </section>
  );
}

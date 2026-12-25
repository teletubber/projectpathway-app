// Electron main process: creates the ProjectPathway window.
const { app, BrowserWindow, Menu, protocol, net, ipcMain, safeStorage, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createSaves } = require('./saves.cjs');
const { createCoach } = require('./coach.cjs');
const { createGames } = require('./games.cjs');

app.setName('ProjectPathway');

// The app's files are served from a private "app://" address instead of
// file://. This lets the chess engine use several CPU cores, which needs
// the two "cross-origin isolation" headers added below.
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
  },
]);

const distDir = path.join(__dirname, '..', 'dist');

function registerAppProtocol() {
  protocol.handle('app', async (request) => {
    const { pathname } = new URL(request.url);
    const relative = decodeURIComponent(pathname).replace(/^\/+/, '') || 'index.html';
    const filePath = path.normalize(path.join(distDir, relative));
    if (!filePath.startsWith(distDir)) {
      return new Response('Not found', { status: 404 });
    }
    const response = await net.fetch(pathToFileURL(filePath).toString());
    const headers = new Headers(response.headers);
    headers.set('Cross-Origin-Opener-Policy', 'same-origin');
    headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
    if (filePath.endsWith('.wasm')) headers.set('Content-Type', 'application/wasm');
    return new Response(response.body, { status: response.status, headers });
  });
}

ipcMain.on('app-version', (event) => {
  event.returnValue = app.getVersion();
});

// Practice progress, settings and the player's own courses are JSON files in
// the app's data folder (%APPDATA%/ProjectPathway on Windows). They survive
// updates and are backed up; see saves.cjs.
let savesStore = null;
const saves = () => (savesStore ??= createSaves(app.getPath('userData'), app.getVersion()));

ipcMain.on('store-load', (event, name) => {
  event.returnValue = saves().load(name);
});
ipcMain.on('store-save', (event, name, text) => {
  event.returnValue = saves().save(name, text);
});

// The chess coach (see coach.cjs). Errors go back as { error: code }.
let coachService = null;
const coach = () =>
  (coachService ??= createCoach({
    folder: app.getPath('userData'),
    fetch: (url, options) => net.fetch(url, options),
    safeStorage,
    // Lets a test stand in for Google; never used in the installed app.
    base: app.isPackaged ? undefined : process.env.PATHWAY_COACH_URL,
  }));
const asking = new Map();
const answer = async (work) => {
  try {
    return (await work()) ?? {};
  } catch (err) {
    if (!err.code) console.error('Coach:', err);
    return { error: err.code ?? 'service' };
  }
};

ipcMain.handle('coach-has-key', () => coach().hasKey());
ipcMain.handle('coach-set-key', (_event, key) => answer(() => coach().setKey(key)));
ipcMain.handle('coach-remove-key', () => answer(() => coach().removeKey()));
ipcMain.handle('coach-open-key-page', () => shell.openExternal(coach().keyPage));
ipcMain.handle('coach-ask', (event, id, request) =>
  answer(async () => {
    const stop = new AbortController();
    asking.set(id, stop);
    // The pieces are only a preview: the last ones can arrive after the final
    // result, so that carries the whole text, also when the answer broke off.
    let all = '';
    try {
      const { model, check } = await coach().ask(request, (text) => {
        all += text;
        if (!event.sender.isDestroyed()) event.sender.send('coach-text', id, text);
      }, stop.signal);
      return { model, check, text: all };
    } catch (err) {
      if (!err.code) throw err;
      return { error: err.code, text: all };
    } finally {
      asking.delete(id);
    }
  }));
ipcMain.on('coach-stop', (_event, id) => asking.get(id)?.abort());

// The player's games on Lichess and Chess.com (see games.cjs). Errors go back as { error: code }.
let gamesService = null;
const onlineGames = () =>
  (gamesService ??= createGames({
    fetch: (url, options) => net.fetch(url, options),
    // Lets a test stand in for both sites; never used in the installed app.
    ...(!app.isPackaged && process.env.PATHWAY_GAMES_URL
      ? { lichess: process.env.PATHWAY_GAMES_URL, chesscom: process.env.PATHWAY_GAMES_URL }
      : {}),
  }));
const gamesAnswer = async (work) => {
  try {
    return await work();
  } catch (err) {
    if (!err.code) console.error('Games:', err);
    return { error: err.code ?? 'service' };
  }
};
ipcMain.handle('games-player', (_event, site, username) => gamesAnswer(() => onlineGames().player(site, username)));
ipcMain.handle('games-rating', (_event, site, username) => gamesAnswer(() => onlineGames().rating(site, username)));
ipcMain.handle('games-list', (_event, site, username, options) => gamesAnswer(() => onlineGames().games(site, username, options)));
ipcMain.handle('games-open', (_event, url) => {
  if (/^https:\/\/(lichess\.org|www\.chess\.com)\//.test(String(url))) return shell.openExternal(url);
});

// The pages linked from "About and licenses" in Settings.
ipcMain.handle('open-page', (_event, url) => {
  if (/^https:\/\/(github\.com|database\.lichess\.org)(\/|$)/.test(String(url))) return shell.openExternal(url);
});

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 900,
    minHeight: 640,
    title: 'ProjectPathway',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    backgroundColor: '#1e1e24',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  Menu.setApplicationMenu(null);

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  win.loadURL(devUrl || 'app://pathway/index.html');
  if (process.argv.includes('--self-test')) runSelfTest(win);
  return win;
}

// Used by the Windows build check: opens the board, waits for Stockfish to
// produce an evaluation, prints it and exits (code 0 = worked).
function runSelfTest(win) {
  const js = (code) => win.webContents.executeJavaScript(code);
  const report = (msg) => {
    console.log(msg);
    // Windows GUI apps have no console, so also write the result to a file.
    require('node:fs').writeFileSync(path.join(process.cwd(), 'self-test.txt'), msg);
  };
  const fail = (msg) => {
    report(`SELF-TEST FAILED: ${msg}`);
    app.exit(1);
  };
  setTimeout(() => fail('timed out'), 90000);
  win.webContents.once('did-finish-load', async () => {
    try {
      await new Promise((r) => setTimeout(r, 1000));
      const rows = await js(`document.querySelectorAll('.tree .row').length`);
      if (!rows) return fail('opening library is empty');
      await js(`[...document.querySelectorAll('.tab')].find((b) => b.textContent.includes('Analysis')).click()`);
      for (let i = 0; i < 60; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        const label = await js(`document.querySelector('.engine-label')?.textContent ?? ''`);
        const score = await js(`document.querySelector('.evalbar-label')?.textContent ?? ''`);
        if (/depth (1[2-9]|2\d)/.test(label) && /^[+-]?(\d|M)/.test(score)) {
          const isolated = await js('crossOriginIsolated');
          report(`SELF-TEST OK: title=${win.getTitle()} libraryRows=${rows} eval=${score} ${label} multithreaded=${isolated}`);
          app.exit(0);
          return;
        }
      }
      fail('no evaluation from Stockfish');
    } catch (e) {
      fail(String(e));
    }
  });
}

app.whenReady().then(() => {
  registerAppProtocol();
  saves().backUpAll();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

module.exports = { createWindow };

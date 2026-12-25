// The player's saved files (progress, settings, custom courses, puzzles, repertoire), kept in the
// app's data folder, which installing a new version never touches.
//
// Every file is backed up once per day and once per app version, before
// anything is changed. If a file can't be read, the newest good backup is
// used instead of starting from zero, and the damaged file is kept aside.
const fs = require('node:fs');
const path = require('node:path');

const NAMES = ['progress', 'settings', 'custom-courses', 'puzzles', 'repertoire'];
/** Finished game reviews (can always be made again) and the game being played against Stockfish: not backed up. */
const CACHES = ['game-reviews', 'play'];
const KEEP_BACKUPS = 14;

function createSaves(folder, version) {
  const backups = path.join(folder, 'backups');
  const fileOf = (name) => path.join(folder, `${name}.json`);

  /** The file's text; null when there is no such file, undefined when it can't be read or isn't valid. */
  function read(file) {
    let error;
    // A virus scanner can hold a file for a moment, so try more than once.
    for (let i = 0; i < 3; i++) {
      try {
        const text = fs.readFileSync(file, 'utf8');
        const value = JSON.parse(text);
        return value && typeof value === 'object' ? text : undefined;
      } catch (err) {
        if (err.code === 'ENOENT') return null;
        error = err;
      }
    }
    console.error(`Could not read ${file}:`, error);
    return undefined;
  }

  /** Backups of one file, newest first. */
  function backupsOf(name) {
    try {
      return fs
        .readdirSync(backups)
        .filter((f) => f.startsWith(`${name}.`) && f.endsWith('.json'))
        .map((f) => path.join(backups, f))
        .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
    } catch {
      return [];
    }
  }

  function writeSafely(file, text) {
    // Write to a temporary file first, so a crash can't leave half a file.
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, text, 'utf8');
    fs.renameSync(tmp, file);
  }

  function backUp(name) {
    const text = read(fileOf(name));
    if (!text) return;
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const target = path.join(backups, `${name}.${day}.v${version}.json`);
    if (fs.existsSync(target)) return;
    fs.mkdirSync(backups, { recursive: true });
    writeSafely(target, text);
    for (const old of backupsOf(name).slice(KEEP_BACKUPS)) fs.unlinkSync(old);
  }

  return {
    load(name) {
      if (CACHES.includes(name)) return read(fileOf(name)) ?? null;
      if (!NAMES.includes(name)) return null;
      const text = read(fileOf(name));
      if (typeof text === 'string') return text;
      // A missing file is normal on a first start; then there are no backups either.
      for (const b of backupsOf(name)) {
        const saved = read(b);
        if (typeof saved !== 'string') continue;
        try {
          if (text === undefined) fs.copyFileSync(fileOf(name), path.join(folder, `${name}.damaged-${Date.now()}.txt`));
          writeSafely(fileOf(name), saved);
        } catch (err) {
          console.error(`Could not restore ${name}:`, err);
        }
        return saved;
      }
      return null;
    },

    save(name, text) {
      if (![...NAMES, ...CACHES].includes(name) || typeof text !== 'string') return false;
      try {
        if (NAMES.includes(name)) backUp(name);
      } catch (err) {
        console.error(`Could not back up ${name}:`, err);
      }
      try {
        writeSafely(fileOf(name), text);
        return true;
      } catch (err) {
        console.error(`Could not save ${name}:`, err);
        return false;
      }
    },

    /** Called when the app starts. */
    backUpAll() {
      for (const name of NAMES) {
        try {
          backUp(name);
        } catch (err) {
          console.error(`Could not back up ${name}:`, err);
        }
      }
    },
  };
}

module.exports = { createSaves };

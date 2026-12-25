# ProjectPathway

A free Windows app for learning chess openings, midgames and endgames. It has courses that explain every move in plain language, practice that brings back what you missed, puzzles, and reviews of your own games. It is written for players rated around 800, and most of it works offline.

## Download

**[Download ProjectPathway for Windows](https://github.com/teletubber/projectpathway-app/releases/latest/download/ProjectPathway-Setup.exe)** (about 200 MB)

It needs a regular PC with Windows 10 or 11. There is no Mac or phone version.

1. Open the downloaded file.
2. Windows may say "Windows protected your PC", because the app isn't signed with a paid certificate. Click **More info**, then **Run anyway**. If Smart App Control is on, it may block the app completely.
3. Follow the installer, then open ProjectPathway from the desktop.

**To update,** download the new version from this page and install it over the old one. Your progress stays.

## Optional setup

Courses, practice and puzzles work right away. In the app's **Settings** you can also add:

- **Your Lichess or Chess.com username,** to review your own games. No password is needed.
- **A free Google key,** for the chess coach you can ask questions. Google requires you to be 18 or older, and can read what you send on its free plan.

## License

ProjectPathway is free software under the [GNU General Public License, version 3](LICENSE). It comes with no warranty. All of its code is on this page, and each release has the code it was built from. The app lists the work it builds on, including Stockfish and the Lichess chess board, under **Settings → About and licenses**.

To build it yourself on Windows, install Node.js 22, then run `npm ci` and `npm run dist`. The installer appears in `release/`.

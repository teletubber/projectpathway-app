// The parts ProjectPathway is built from. Stockfish and chessground are under
// the GNU GPL, version 3, so the app as a whole is too, and everyone who gets
// the app must be able to get its code. See LICENSE.
import gpl from '../../LICENSE?raw';
import chessjs from '../../node_modules/chess.js/LICENSE?raw';
import react from '../../node_modules/react/LICENSE?raw';

/** Where the app and its code can be downloaded. Also allowed in electron/main.cjs. */
export const APP_PAGE = 'https://github.com/teletubber/projectpathway-app';

export interface Part {
  name: string;
  use: string;
  license: string;
  url: string;
}

export const PARTS: Part[] = [
  { name: 'Stockfish 19', use: 'The chess engine, by the Stockfish developers', license: 'GPL 3', url: 'https://github.com/official-stockfish/Stockfish' },
  { name: 'Stockfish.js 19.0.2', use: 'Stockfish made to run inside an app, by Nathan Rugg', license: 'GPL 3', url: 'https://github.com/nmrugg/stockfish.js' },
  { name: 'chessground', use: 'The chess board, from Lichess, with pieces by Colin M.L. Burnett', license: 'GPL 3 or later', url: 'https://github.com/lichess-org/chessground' },
  { name: 'chess.js', use: 'The rules of chess, by Jeff Hlywa', license: 'BSD 2-Clause', url: 'https://github.com/jhlywa/chess.js' },
  { name: 'React', use: 'The screens, by Meta', license: 'MIT', url: 'https://github.com/facebook/react' },
  { name: 'Electron', use: 'The app window. Its own notices are in the folder where the app is installed', license: 'MIT and others', url: 'https://github.com/electron/electron' },
  { name: 'Lichess opening names', use: 'The names in the Library', license: 'CC0 (public domain)', url: 'https://github.com/lichess-org/chess-openings' },
  { name: 'Lichess database', use: 'The puzzles, and how often each reply is played', license: 'CC0 (public domain)', url: 'https://database.lichess.org' },
];

export const LICENSE_TEXTS = [
  { title: 'GNU General Public License, version 3', text: gpl },
  { title: 'chess.js license (BSD 2-Clause)', text: chessjs },
  { title: 'React license (MIT)', text: react },
];

/** Opens one of the pages above in the player's browser. */
export const openPage = (url: string) => void window.pathway?.openPage?.(url);

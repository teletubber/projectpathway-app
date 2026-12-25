// The kinds of puzzles: what the player can choose, and the words for each.

export interface Theme {
  id: string;
  name: string;
  /** What it means, for a player rated about 800. */
  text: string;
  /** Shown as the first hint. */
  hint: string;
}

export const THEME_GROUPS: { name: string; themes: Theme[] }[] = [
  {
    name: 'Checkmates',
    themes: [
      { id: 'mateIn1', name: 'Mate in 1', text: 'One move ends the game: the king is in check and has no way out.', hint: 'There is a checkmate in one move. Go through every check you have.' },
      { id: 'mateIn2', name: 'Mate in 2', text: 'You force checkmate in two moves, whatever the other side answers.', hint: 'There is a forced checkmate in two moves. Start with the moves that leave the king the fewest squares.' },
      { id: 'mateIn3', name: 'Mate in 3', text: 'You force checkmate in three moves. Checks usually keep the other side from doing anything else.', hint: 'There is a forced checkmate in three moves. Look at checks first, even ones that give up a piece.' },
      { id: 'backRankMate', name: 'Back-rank mate', text: "A rook or queen gives mate on the king's first row, because the king's own pawns block its way out.", hint: "The king is shut in behind its own pawns. Can a rook or queen reach its back row?" },
      { id: 'smotheredMate', name: 'Smothered mate', text: "A knight gives mate to a king that is completely surrounded by its own pieces.", hint: "The king's own pieces are in its way. Knights can jump over them." },
    ],
  },
  {
    name: 'Winning material',
    themes: [
      { id: 'hangingPiece', name: 'Hanging piece', text: 'A piece is hanging when nothing protects it, or not enough does, so it can simply be taken.', hint: "One of the other side's pieces isn't protected well enough." },
      { id: 'fork', name: 'Fork', text: 'One piece attacks two or more things at once, and only one of them can be saved.', hint: 'Look for a square from which one piece attacks two things at once.' },
      { id: 'pin', name: 'Pin', text: "A pinned piece can't move, or shouldn't, because something more valuable stands behind it on the same line.", hint: "A piece that is stuck in front of something more valuable can't defend properly." },
      { id: 'skewer', name: 'Skewer', text: 'A valuable piece is attacked and has to move away, and the piece behind it on the same line is taken.', hint: 'Attack a valuable piece that has something else behind it on the same line.' },
      { id: 'discoveredAttack', name: 'Discovered attack', text: 'A piece moves out of the way and opens an attack by the piece behind it, so two things happen in one move.', hint: 'Moving one piece can open a line for the piece behind it.' },
      { id: 'trappedPiece', name: 'Trapped piece', text: "A piece that has no safe square left can be attacked and won, even if it isn't hanging yet.", hint: 'One piece has almost no safe squares left.' },
    ],
  },
  {
    name: 'Clever ideas',
    themes: [
      { id: 'sacrifice', name: 'Sacrifice', text: 'You give up material on purpose, because what you get back is worth more.', hint: 'Giving something up can be worth it here.' },
      { id: 'deflection', name: 'Deflection', text: 'A piece that guards something important is forced away from its job.', hint: 'One piece is doing an important defending job. Can you force it away?' },
      { id: 'attraction', name: 'Attraction', text: 'A piece, often the king, is lured onto a square where it can be hit.', hint: 'Can you force the king or queen onto a worse square?' },
      { id: 'defensiveMove', name: 'Defense', text: 'You are under attack, and one precise move keeps you safe.', hint: 'Ask what the other side threatens, and stop it.' },
      { id: 'quietMove', name: 'Quiet move', text: 'A strong move that is neither a check nor a capture, but sets up a threat that is hard to stop.', hint: "The best move isn't a check or a capture." },
    ],
  },
  {
    name: 'Endgames',
    themes: [
      { id: 'pawnEndgame', name: 'Pawn endgames', text: 'Only kings and pawns are left. The kings do the fighting, and one tempo often decides.', hint: 'Count the moves until a pawn becomes a queen, for both sides.' },
      { id: 'rookEndgame', name: 'Rook endgames', text: 'Kings, pawns and rooks. An active rook is usually worth more than a pawn.', hint: 'Look for the most active move with your rook or king.' },
      { id: 'promotion', name: 'Promotion', text: 'A pawn reaches the other end of the board and becomes a queen.', hint: 'A pawn is close to becoming a queen. What is in its way?' },
      { id: 'advancedPawn', name: 'Advanced pawn', text: 'A pawn deep in enemy territory ties down pieces, because it is always threatening to promote.', hint: 'Your far-advanced pawn is the key.' },
    ],
  },
];

export const THEMES: Theme[] = THEME_GROUPS.flatMap((g) => g.themes);
const byId = new Map(THEMES.map((t) => [t.id, t]));
export const themeById = (id: string) => byId.get(id);

/** The themes worth naming, the most telling first: a mate in 2 with a pin is about the mate. */
export const knownThemes = (ids: string[]): Theme[] => THEMES.filter((t) => ids.includes(t.id));

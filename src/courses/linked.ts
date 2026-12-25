// Courses that also belong to an opening under another name. Lichess often
// has several names for what a player calls one opening: the London System is
// "London System" after 1.d4 Nf6 2.Nf3 g6 3.Bf4, but "Queen's Pawn Game:
// Accelerated London System" after 1.d4 d5 2.Bf4. A course is attached to one
// name (its "opening"), so without this list the library would show only one
// side's course under the others.
//
// Opening name -> ids of the courses to show there as well.
// `npm run test-sections` checks that they all exist.
export const LINKED_COURSES: Record<string, string[]> = {
  "Queen's Pawn Game: Accelerated London System": ['london-system', 'london-system-black'],
  "Queen's Pawn Game: London System": ['london-system', 'london-system-black'],
  'Indian Defense: London System': ['london-system', 'london-system-black'],
  'Indian Defense: Accelerated London System': ['london-system', 'london-system-black'],
  'Colle System': ['colle-system', 'colle-system-black'],
  "Queen's Gambit": ['queens-gambit-declined', 'queens-gambit-accepted', 'slav-defense'],
  "Queen's Gambit Declined": ['queens-gambit'],
  'Richter-Veresov Attack': ['jobava-veresov-black'],
  'Pterodactyl Defense': ['modern-defense-white', 'modern-d4-white'],
  'Vienna Gambit': ['vienna-gambit-white', 'vienna-gambit-black'],
  "King's Knight Opening": ['italian-game-black', 'ruy-lopez-black', 'petrovs-defense'],
  "King's Indian Attack": ['nf3-black'],
  'East Indian Defense': ['kings-indian-white', 'grunfeld-white'],
  "Pseudo Queen's Indian Defense": ['queens-indian-white'],
  'Montevideo Defense': ['mikenas-defense'],
  'English Opening': ['kings-english-black', 'symmetrical-black', 'anglo-indian-black', 'agincourt-black'],
  "English Opening: Anglo-Indian Defense, King's Knight Variation": ['anglo-indian-black'],
  'English Orangutan': ['anglo-indian-black'],
};

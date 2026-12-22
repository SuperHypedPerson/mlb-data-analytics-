/**
 * Comparison pool for the comps engine.
 *
 * Grades are editorial approximations of each player's tools as a young big leaguer, and `outcome` is the
 * role he reached on the 20-80 scale. They are not published scouting grades. Edit freely: the engine only
 * needs the vectors to be on the same scale.
 *
 * Hitters:  contact, discipline, rawPower, gamePower, run, field, arm, height, weight, outcome
 * Pitchers: velocity, movement, release, secondaries, command, whiff, durability, height, weight, outcome
 */
type Row = [name: string, positions: string, ...values: number[]];

export const HITTER_KEYS = ['contact', 'discipline', 'rawPower', 'gamePower', 'run', 'field', 'arm'] as const;
export const PITCHER_KEYS = ['velocity', 'movement', 'release', 'secondaries', 'command', 'whiff', 'durability'] as const;

const HITTERS: Row[] = [
  ['Bobby Witt Jr.', 'SS', 60, 45, 60, 60, 80, 65, 60, 73, 200, 75],
  ['Francisco Lindor', 'SS', 55, 50, 50, 55, 55, 65, 60, 71, 190, 70],
  ['Corey Seager', 'SS', 60, 55, 65, 65, 30, 50, 60, 76, 215, 70],
  ['Trea Turner', 'SS', 60, 45, 50, 50, 80, 50, 50, 74, 185, 65],
  ['Xander Bogaerts', 'SS', 60, 55, 50, 50, 45, 50, 50, 73, 215, 65],
  ['Dansby Swanson', 'SS', 45, 50, 50, 50, 55, 65, 50, 73, 190, 55],
  ['Trevor Story', 'SS', 45, 45, 60, 60, 65, 60, 50, 74, 210, 60],
  ['J.P. Crawford', 'SS', 50, 65, 35, 35, 45, 60, 55, 74, 200, 50],
  ['Orlando Arcia', 'SS', 45, 35, 40, 40, 50, 55, 55, 72, 185, 45],
  ['Nick Ahmed', 'SS', 40, 40, 35, 35, 50, 70, 55, 74, 200, 45],
  ['Jose Altuve', '2B', 75, 45, 45, 55, 65, 50, 40, 66, 165, 70],
  ['Luis Arraez', '2B', 80, 50, 30, 25, 35, 40, 35, 70, 175, 55],
  ['Jeff McNeil', '2B', 65, 45, 35, 40, 50, 50, 45, 73, 190, 50],
  ['Brandon Lowe', '2B', 40, 50, 60, 60, 45, 45, 40, 70, 185, 55],
  ['Nico Hoerner', '2B', 65, 45, 35, 30, 60, 65, 45, 73, 200, 55],
  ['Kolten Wong', '2B', 50, 50, 40, 40, 55, 65, 45, 67, 185, 50],
  ['Tony Kemp', '2B', 55, 55, 25, 25, 55, 45, 35, 66, 160, 40],
  ['Alex Bregman', '3B', 60, 65, 45, 50, 45, 60, 50, 72, 190, 65],
  ['Austin Riley', '3B', 50, 45, 65, 65, 40, 45, 60, 75, 240, 65],
  ['Matt Chapman', '3B', 40, 55, 65, 55, 50, 70, 70, 72, 215, 60],
  ['Ryan McMahon', '3B', 40, 55, 60, 50, 45, 60, 55, 74, 220, 50],
  ["Ke'Bryan Hayes", '3B', 50, 45, 50, 35, 50, 75, 55, 70, 205, 45],
  ['Eugenio Suárez', '3B', 40, 50, 60, 65, 35, 45, 50, 71, 215, 55],
  ['Patrick Wisdom', '3B', 25, 40, 65, 60, 45, 45, 55, 74, 220, 40],
  ['Matt Olson', '1B', 45, 65, 70, 70, 30, 60, 50, 77, 225, 65],
  ['Pete Alonso', '1B', 50, 50, 70, 70, 30, 40, 40, 75, 245, 65],
  ['Kyle Schwarber', 'COF 1B', 40, 70, 70, 75, 35, 35, 50, 72, 230, 60],
  ['Rhys Hoskins', '1B', 40, 60, 60, 60, 35, 40, 40, 76, 245, 50],
  ['Rowdy Tellez', '1B', 45, 45, 65, 55, 20, 40, 40, 76, 255, 45],
  ['Bobby Dalbec', '1B 3B', 25, 40, 65, 55, 40, 45, 55, 76, 227, 35],
  ['Julio Rodríguez', 'CF', 50, 45, 70, 60, 65, 60, 60, 75, 225, 70],
  ['Byron Buxton', 'CF', 40, 40, 65, 60, 80, 70, 65, 74, 190, 60],
  ['Brandon Nimmo', 'CF COF', 55, 70, 50, 45, 55, 50, 40, 75, 205, 60],
  ['Cedric Mullins', 'CF', 50, 50, 45, 45, 65, 60, 35, 68, 175, 50],
  ['Steven Kwan', 'COF CF', 75, 60, 30, 30, 60, 65, 50, 69, 170, 55],
  ['Myles Straw', 'CF', 50, 50, 25, 20, 65, 65, 55, 70, 178, 40],
  ['Michael A. Taylor', 'CF', 35, 35, 50, 45, 60, 65, 60, 76, 215, 45],
  ['Aaron Judge', 'COF CF', 50, 70, 80, 80, 45, 55, 60, 79, 282, 80],
  ['Kyle Tucker', 'COF', 60, 65, 55, 60, 50, 55, 50, 76, 199, 65],
  ['Hunter Renfroe', 'COF', 40, 40, 65, 60, 45, 50, 70, 73, 230, 50],
  ['Max Kepler', 'COF', 50, 55, 55, 50, 50, 60, 50, 76, 225, 50],
  ['Joey Gallo', 'COF 1B', 20, 65, 80, 70, 50, 55, 65, 77, 250, 45],
  ['J.T. Realmuto', 'C', 50, 45, 55, 50, 65, 60, 65, 73, 212, 65],
  ['Will Smith', 'C', 55, 60, 50, 55, 45, 50, 50, 70, 195, 60],
  ['Adley Rutschman', 'C', 60, 65, 50, 50, 40, 60, 50, 74, 230, 60],
  ['Sean Murphy', 'C', 40, 50, 60, 50, 30, 65, 65, 75, 228, 55],
  ['Austin Hedges', 'C', 25, 30, 45, 35, 35, 75, 60, 73, 223, 40],
  ['Jose Trevino', 'C', 45, 35, 40, 35, 25, 70, 45, 71, 215, 40],
  ['Tyler Stephenson', 'C', 45, 55, 50, 45, 35, 45, 50, 76, 225, 50],
];

const PITCHERS: Row[] = [
  ['Gerrit Cole', 'SP', 70, 65, 55, 65, 60, 65, 70, 76, 220, 75],
  ['Paul Skenes', 'SP', 75, 55, 60, 65, 65, 65, 65, 78, 235, 75],
  ['Tarik Skubal', 'SP', 70, 60, 55, 65, 65, 65, 55, 75, 240, 75],
  ['Zack Wheeler', 'SP', 70, 60, 65, 55, 65, 60, 60, 76, 195, 75],
  ['Spencer Strider', 'SP', 70, 65, 60, 60, 50, 75, 40, 72, 195, 65],
  ['Tyler Glasnow', 'SP', 70, 65, 75, 65, 45, 70, 30, 80, 225, 60],
  ['Dylan Cease', 'SP', 65, 60, 50, 65, 40, 65, 65, 74, 195, 60],
  ['Logan Webb', 'SP', 50, 65, 55, 65, 70, 45, 75, 73, 220, 65],
  ['Max Fried', 'SP', 55, 60, 50, 65, 60, 50, 50, 76, 190, 65],
  ['Framber Valdez', 'SP', 55, 60, 50, 60, 50, 50, 70, 71, 239, 60],
  ['Aaron Nola', 'SP', 45, 55, 45, 60, 65, 55, 75, 74, 200, 60],
  ['George Kirby', 'SP', 60, 55, 50, 50, 80, 50, 55, 76, 215, 60],
  ['Kyle Hendricks', 'SP', 20, 45, 45, 65, 75, 35, 60, 75, 190, 55],
  ['Nestor Cortes', 'SP', 35, 60, 45, 50, 60, 50, 40, 71, 210, 50],
  ['Marco Gonzales', 'SP', 25, 45, 45, 50, 65, 30, 55, 73, 205, 45],
  ['Ranger Suárez', 'SP', 35, 50, 50, 55, 60, 40, 45, 73, 217, 55],
  ['Tyler Anderson', 'SP', 25, 45, 55, 60, 60, 40, 50, 74, 220, 50],
  ['Jesús Luzardo', 'SP', 65, 55, 50, 60, 50, 60, 40, 72, 218, 55],
  ['Bailey Ober', 'SP', 35, 55, 75, 55, 65, 50, 45, 81, 260, 50],
  ['Joe Ryan', 'SP', 45, 65, 65, 45, 65, 60, 50, 74, 205, 55],
  ['Jack Flaherty', 'SP', 50, 50, 50, 60, 45, 55, 45, 76, 225, 50],
  ['Mitch Keller', 'SP', 55, 55, 45, 50, 50, 45, 60, 74, 220, 50],
  ['Casey Mize', 'SP', 55, 45, 50, 55, 55, 40, 40, 75, 212, 50],
  ['Griffin Canning', 'SP', 50, 50, 45, 50, 45, 45, 35, 74, 180, 40],
  ['Matt Manning', 'SP', 50, 50, 65, 45, 45, 35, 40, 78, 195, 35],
  ['Forrest Whitley', 'SP', 60, 50, 60, 50, 35, 50, 25, 79, 238, 35],
  ['Edwin Díaz', 'RP', 75, 60, 60, 70, 45, 80, 45, 75, 165, 65],
  ['Josh Hader', 'RP', 65, 70, 60, 60, 45, 80, 55, 75, 180, 65],
  ['Emmanuel Clase', 'RP', 80, 70, 50, 65, 65, 60, 55, 74, 206, 60],
  ['Devin Williams', 'RP', 55, 55, 50, 75, 45, 75, 45, 74, 200, 60],
  ['Ryan Helsley', 'RP', 80, 60, 50, 60, 45, 65, 40, 74, 230, 55],
  ['Jason Adam', 'RP', 55, 55, 50, 65, 50, 60, 45, 75, 229, 50],
  ['A.J. Puk', 'RP', 65, 55, 65, 60, 45, 60, 30, 79, 248, 50],
  ['James Karinchak', 'RP', 60, 70, 50, 55, 25, 70, 35, 75, 215, 40],
  ['Matt Strahm', 'RP SP', 50, 60, 50, 50, 60, 55, 45, 74, 190, 50],
  ['Garrett Whitlock', 'RP SP', 55, 60, 50, 55, 60, 50, 40, 77, 225, 50],
];

export interface HistoricalPlayer { name: string; kind: 'hitter' | 'pitcher'; positions: string[]; vector: number[]; height: number; weight: number; outcome: number }

const build = (rows: Row[], kind: 'hitter' | 'pitcher'): HistoricalPlayer[] =>
  rows.map(([name, positions, ...v]) => ({ name, kind, positions: positions.split(' '), vector: v.slice(0, 7), height: v[7], weight: v[8], outcome: v[9] }));

export const HISTORICAL_PLAYERS = [...build(HITTERS, 'hitter'), ...build(PITCHERS, 'pitcher')];

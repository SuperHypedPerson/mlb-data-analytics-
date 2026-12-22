/**
 * Builds src/data/prospects.json, the demo board. Every player is fictional.
 *
 * Each row states the future tool grades we want. The script runs the grading engine backwards to get the
 * metrics that would produce them, adds a little noise, and writes raw data only. The app then grades that
 * raw data from scratch, so nothing on the board is a stored score.
 *
 *   npm run seed
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { mergeBaselines, SHIPPED_BASELINES } from '../src/data/baselines.ts';
import { AMATEUR_SKILL_OFFSET, COMPONENTS, DEFAULT_WEIGHTS, evaluate, projectionYears, roundGrade } from '../src/models/archetypeEngine.ts';
import { clamp, DEFAULT_TRANSLATION, tierKeyFor } from '../src/models/translationEngine.ts';
import type { ClassYear, Component, Level, Pitch, PitchType, Position, Prospect, StatLine } from '../src/types.ts';

const measuredPath = new URL('../src/data/generated/baselines.json', import.meta.url);
const base = mergeBaselines(SHIPPED_BASELINES, existsSync(measuredPath) ? JSON.parse(readFileSync(measuredPath, 'utf8')) : undefined);

let seed = 20270711;
const rand = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const noise = (sd: number) => (rand() + rand() + rand() - 1.5) * 1.4 * sd;
const round = (x: number, d: number) => Number(x.toFixed(d));

const HITTER_TOOLS: Component[] = ['contact', 'discipline', 'rawPower', 'gamePower', 'run', 'field', 'arm'];
const CATCHER_TOOLS: Component[] = ['receiving', 'popTime', 'gameCalling'];
const PITCHER_TOOLS: Component[] = ['velocity', 'movement', 'release', 'command', 'whiff', 'deception'];

interface Row {
  name: string; pos: Position; lvl: Level; cls: ClassYear; yr: number;
  /** School, then conference for colleges or state for everyone else. */
  school: [string, string]; commit?: string; elite?: boolean;
  age: number; body: [heightIn: number, weightLbs: number]; bt: [bats: string, throws: string];
  /** Future grades, in the order of the tool lists above. */
  tools: number[]; pitches?: string; perf: number;
  rank?: number; ask?: number; views?: [scout: number, crosschecker: number];
  summer?: 'CAPE_COD' | 'SHOWCASE';
  med?: { effort?: number; velo?: number; counts?: number[]; inj?: [year: number, what: string, severity: 1 | 2 | 3][] };
  makeup?: string; report: string;
}

const D1 = 'NCAA_D1', HS = 'HS_PREP';
const ROWS: Row[] = [
  // ---------- 2027 class: Division I bats ----------
  { name: 'Cade Merrowin', pos: 'SS', lvl: D1, cls: 'JR', yr: 2027, school: ['Vanderbilt', 'SEC'], age: 21.0, body: [74, 198], bt: ['L', 'R'], tools: [60, 55, 55, 58, 58, 60, 58], perf: 2.0, rank: 1, ask: 0.97, views: [5, 5], summer: 'CAPE_COD', makeup: 'Team captain. Runs infield meetings and studies opposing pitchers.', report: 'The most complete player in the class. Average or better at everything, with enough range to stay at shortstop and a swing that finds the gaps to all fields.' },
  { name: 'Tobias Renngard', pos: 'CF', lvl: D1, cls: 'JR', yr: 2027, school: ['LSU', 'SEC'], age: 21.3, body: [73, 205], bt: ['R', 'R'], tools: [52, 50, 60, 60, 65, 60, 55], perf: 1.6, rank: 4, ask: 1.0, views: [5, 0], summer: 'CAPE_COD', makeup: 'High motor. Plays through contact.', report: 'Power and speed in center field. Chase against spin is the only thing between this bat and an All-Star outcome.' },
  { name: 'Holden Vassarette', pos: '1B', lvl: D1, cls: 'JR', yr: 2027, school: ['Florida', 'SEC'], age: 21.4, body: [77, 238], bt: ['L', 'L'], tools: [50, 62, 72, 70, 30, 50, 45], perf: 2.2, rank: 11, ask: 0.95, views: [-5, -5], report: 'Left-handed thump. Best exit velocities in the class and a patient eye. The bat has to carry all of it.' },
  { name: 'Dax Okonjo-Reyes', pos: '3B', lvl: D1, cls: 'JR', yr: 2027, school: ['North Carolina', 'ACC'], age: 20.7, body: [74, 215], bt: ['R', 'R'], tools: [54, 55, 60, 60, 45, 55, 62], perf: 1.7, rank: 9, ask: 1.0, views: [0, 0], summer: 'CAPE_COD', report: 'Young for the class, with a strong arm at third and loud contact to the pull side. Hit five homers with wood on the Cape.' },
  { name: 'Ellison Quade', pos: 'C', lvl: D1, cls: 'JR', yr: 2027, school: ['Georgia Tech', 'ACC'], age: 21.1, body: [73, 212], bt: ['S', 'R'], tools: [55, 60, 52, 52, 38, 52, 55, 57, 55, 58], perf: 1.7, rank: 7, ask: 1.0, views: [0, 5], makeup: 'Calls his own game, which is rare in college.', report: 'Switch-hitting catcher who controls the zone from both sides. Solid receiver who should stay behind the plate.' },
  { name: 'Marcus Thibideaux', pos: 'COF', lvl: D1, cls: 'JR', yr: 2027, school: ['Texas A&M', 'SEC'], age: 21.5, body: [75, 225], bt: ['R', 'R'], tools: [44, 52, 68, 65, 48, 48, 60], perf: 1.3, rank: 18, ask: 0.95, views: [5, 10], report: 'Right-field profile with a big arm and bigger raw power. Strikeouts climbed in conference play.' },
  { name: 'Nico Valdespino', pos: '2B', lvl: D1, cls: 'JR', yr: 2027, school: ['Miami (FL)', 'ACC'], age: 21.2, body: [70, 178], bt: ['L', 'R'], tools: [65, 62, 38, 42, 60, 55, 42], perf: 1.8, rank: 21, ask: 0.95, views: [-10, -5], makeup: 'First one in the cage every day.', report: 'Rarely swings and misses and rarely chases. The model loves the bat-to-ball. Scouts ask how much damage there will be.' },
  { name: 'Beckett Straughn', pos: 'CF', lvl: D1, cls: 'JR', yr: 2027, school: ['Coastal Carolina', 'Sun Belt'], age: 21.6, body: [71, 182], bt: ['L', 'L'], tools: [58, 58, 42, 42, 70, 65, 45], perf: 1.9, rank: 30, ask: 0.9, views: [0, 0], report: 'Top-of-the-scale runner who covers both gaps and bunts for hits. Mid-major schedule, but the contact rates hold up.' },
  { name: 'Grayson Pellew', pos: 'SS', lvl: D1, cls: 'JR', yr: 2027, school: ['UC Santa Barbara', 'Big West'], age: 20.9, body: [73, 188], bt: ['R', 'R'], tools: [52, 50, 45, 45, 55, 62, 58], perf: 1.4, rank: 38, ask: 0.95, views: [0, 5], report: 'Smooth defender with a quick first step. Added strength this fall, and the doubles followed.' },
  { name: 'Wyatt Dunmorrow', pos: 'C', lvl: D1, cls: 'JR', yr: 2027, school: ['Dallas Baptist', 'CUSA'], age: 21.7, body: [72, 208], bt: ['R', 'R'], tools: [40, 45, 48, 45, 35, 60, 65, 65, 66, 60], perf: 0.7, rank: 47, ask: 0.9, views: [0, 0], report: 'Best throwing catcher in the class. Steals strikes at the bottom of the zone. The bat is a tick light.' },
  { name: 'Isaac Brannigan-Cole', pos: 'COF', lvl: D1, cls: 'JR', yr: 2027, school: ['Oregon State', 'Independent'], age: 21.0, body: [74, 210], bt: ['L', 'R'], tools: [56, 60, 55, 57, 45, 50, 50], perf: 1.9, rank: 15, ask: 1.0, views: [0, -5], summer: 'CAPE_COD', report: 'Polished left-handed bat with more walks than strikeouts. Fits in left field.' },
  // ---------- 2027 class: college seniors ----------
  { name: 'Rhett Culloway', pos: '3B', lvl: D1, cls: 'SR', yr: 2027, school: ['Oklahoma State', 'Big 12'], age: 22.6, body: [73, 218], bt: ['R', 'R'], tools: [50, 55, 56, 57, 38, 50, 52], perf: 1.7, rank: 75, ask: 0.3, views: [0, 0], report: 'Productive four-year starter with real pull power. Out of eligibility, so the price is right.' },
  { name: 'Emerson Tacke', pos: 'C', lvl: D1, cls: 'SR', yr: 2027, school: ['Kentucky', 'SEC'], age: 22.4, body: [72, 205], bt: ['L', 'R'], tools: [47, 54, 42, 42, 35, 52, 52, 54, 52, 60], perf: 0.9, rank: 118, ask: 0.18, views: [0, 0], makeup: 'Pitchers ask to throw to him.', report: 'Trusted receiver and game manager with a left-handed bat. Backup floor.' },
  { name: 'Lorenzo Achterberg', pos: 'SP', lvl: D1, cls: 'SR', yr: 2027, school: ['Wake Forest', 'ACC'], age: 22.5, body: [75, 215], bt: ['R', 'R'], tools: [50, 52, 50, 60, 50, 55], pitches: 'SL54 CH56 CB46', perf: 1.6, rank: 64, ask: 0.35, views: [0, -5], med: { effort: 3, counts: [98, 101, 96] }, report: 'Strike-thrower with four pitches and a plan. Back-end starter who could move fast and sign for savings.' },
  { name: 'Dashiell Morrowby', pos: 'RP', lvl: D1, cls: 'SR', yr: 2027, school: ['Tennessee', 'SEC'], age: 22.7, body: [74, 220], bt: ['R', 'R'], tools: [64, 60, 55, 46, 62, 45], pitches: 'SL60', perf: 1.7, rank: 88, ask: 0.25, views: [0, 0], med: { effort: 5 }, report: 'Two-pitch closer. Fastball touches 99 and the slider finishes hitters.' },
  { name: 'Quincy Abernather', pos: 'COF', lvl: 'NCAA_D2', cls: 'SR', yr: 2027, school: ['Tampa', 'FL'], age: 22.3, body: [73, 208], bt: ['R', 'R'], tools: [50, 52, 55, 55, 48, 48, 50], perf: 2.4, rank: 155, ask: 0.2, views: [0, 0], report: 'Led Division II in slugging. Exit velocities say the power travels.' },
  // ---------- 2027 class: Division I arms ----------
  { name: 'Jonah Kestervane', pos: 'SP', lvl: D1, cls: 'JR', yr: 2027, school: ['Arkansas', 'SEC'], age: 21.2, body: [76, 222], bt: ['R', 'R'], tools: [66, 60, 55, 56, 60, 50], pitches: 'SL65 CH56 CB50', perf: 2.1, rank: 2, ask: 0.98, views: [0, 5], med: { effort: 3, counts: [102, 99, 104] }, makeup: 'Same delivery in the first inning and the seventh.', report: 'Front-of-the-rotation look. Holds 96 into the seventh with a slider that misses bats against both sides.' },
  { name: 'Theo Lindqvist-Barr', pos: 'SP', lvl: D1, cls: 'JR', yr: 2027, school: ['Stanford', 'ACC'], age: 21.0, body: [77, 210], bt: ['L', 'L'], tools: [55, 55, 60, 62, 55, 60], pitches: 'CH64 SL54 CB52', perf: 1.9, rank: 6, ask: 1.0, views: [0, 0], med: { effort: 2 }, report: 'Tall lefty with the best changeup in the class. Fills the zone from a high slot that hitters do not see often.' },
  { name: 'Maddox Fairweather', pos: 'SP', lvl: D1, cls: 'JR', yr: 2027, school: ['Texas', 'SEC'], age: 21.6, body: [75, 208], bt: ['R', 'R'], tools: [64, 68, 60, 42, 66, 50], pitches: 'SW66 CT54 CH42', perf: 1.6, rank: 13, ask: 1.0, views: [-10, -5], med: { effort: 5, velo: 2.6, inj: [[2025, 'Forearm strain, missed five weeks', 1]] }, report: 'A pitching lab favorite. Fastball rides 20 inches and the sweeper moves a foot and a half. Walks come in bunches.' },
  { name: 'Silas Pendergraft', pos: 'SP', lvl: D1, cls: 'JR', yr: 2027, school: ['Clemson', 'ACC'], age: 21.3, body: [74, 205], bt: ['R', 'R'], tools: [56, 54, 52, 57, 54, 50], pitches: 'SL57 CB52 CH52', perf: 1.4, rank: 17, ask: 1.0, views: [0, 0], med: { effort: 3, counts: [108, 104, 111] }, report: 'Four average-to-plus pitches and a clean arm. A safe bet to start.' },
  { name: 'Emmett Rasmusk', pos: 'SP', lvl: D1, cls: 'JR', yr: 2027, school: ['Mississippi State', 'SEC'], age: 21.1, body: [72, 195], bt: ['L', 'L'], tools: [45, 50, 50, 66, 48, 66], pitches: 'CH60 CB52 SL48', perf: 1.7, rank: 34, ask: 0.9, views: [-5, -5], med: { effort: 2 }, report: 'Works at 90 and gets outs anyway. Hides the ball, changes speeds, walks nobody.' },
  { name: 'Cormac Oyelaran', pos: 'SP', lvl: D1, cls: 'JR', yr: 2027, school: ['UCLA', 'Big Ten'], age: 20.8, body: [78, 230], bt: ['R', 'R'], tools: [62, 55, 66, 50, 56, 48], pitches: 'SL58 SP58', perf: 1.2, rank: 23, ask: 1.0, views: [5, 5], med: { effort: 3, inj: [[2024, 'Elbow reconstruction', 3]] }, report: 'Huge extension makes 95 look like 98. Healthy for a full year after surgery as a freshman.' },
  { name: 'Peyton Vandergriff', pos: 'SP', lvl: D1, cls: 'JR', yr: 2027, school: ['East Carolina', 'American'], age: 21.5, body: [74, 200], bt: ['R', 'R'], tools: [54, 58, 50, 54, 55, 52], pitches: 'CB60 SL52 CH46', perf: 1.7, rank: 41, ask: 0.95, views: [0, 0], med: { effort: 3 }, report: 'Hammer curveball with real depth. Missed bats at the best rate in the American.' },
  { name: 'Reuben Castellaneta', pos: 'RP', lvl: D1, cls: 'JR', yr: 2027, school: ['Louisville', 'ACC'], age: 21.4, body: [75, 228], bt: ['R', 'R'], tools: [73, 60, 58, 44, 68, 45], pitches: 'SL66', perf: 2.0, rank: 45, ask: 1.0, views: [0, 0], med: { effort: 5 }, report: 'Has touched 101. Fastball and slider both miss bats, and he could pitch in a big-league bullpen first of anyone here.' },
  { name: 'Anders Whitlowe', pos: 'RP', lvl: D1, cls: 'JR', yr: 2027, school: ['South Alabama', 'Sun Belt'], age: 21.8, body: [73, 190], bt: ['L', 'L'], tools: [52, 62, 60, 48, 60, 58], pitches: 'SW62', perf: 1.6, rank: 102, ask: 0.85, views: [0, -5], med: { effort: 4 }, report: 'Low-slot lefty with a sweeper that starts behind left-handed hitters.' },
  { name: 'Fitzgerald Amaro', pos: 'SWG', lvl: D1, cls: 'JR', yr: 2027, school: ['Arizona', 'Big 12'], age: 21.5, body: [73, 198], bt: ['R', 'R'], tools: [56, 55, 52, 52, 55, 52], pitches: 'CT55 CB52 CH46', perf: 1.1, rank: 95, ask: 0.9, views: [0, 0], med: { effort: 3 }, report: 'Started, closed and pitched long relief in the same month. Velocity plays up in short stints.' },
  // ---------- 2027 class: JUCO and small college ----------
  { name: 'Terrell Jacoway', pos: 'CF', lvl: 'JUCO', cls: 'SO', yr: 2027, school: ['Chipola College', 'FL'], commit: 'Alabama', elite: true, age: 19.8, body: [74, 190], bt: ['R', 'R'], tools: [50, 46, 58, 55, 68, 58, 55], perf: 1.7, rank: 27, ask: 1.15, views: [5, 5], report: 'The biggest riser in junior college. Added 20 pounds and four ticks of exit velocity in a year.' },
  { name: 'Bodhi Lancashire', pos: 'SP', lvl: 'JUCO', cls: 'SO', yr: 2027, school: ['San Jacinto College', 'TX'], commit: 'Houston', elite: true, age: 20.0, body: [76, 215], bt: ['R', 'R'], tools: [64, 56, 57, 46, 57, 45], pitches: 'SL60 CH46', perf: 1.5, rank: 36, ask: 1.1, views: [0, 5], med: { effort: 4, velo: 3.4 }, report: 'Jumped from 92 to 96 in a year. The slider caught up. The strikes are still catching up.' },
  { name: 'Kingston Farrelly', pos: 'SS', lvl: 'JUCO', cls: 'SO', yr: 2027, school: ['Walters State CC', 'TN'], commit: 'Tennessee', elite: true, age: 20.3, body: [71, 180], bt: ['S', 'R'], tools: [55, 52, 40, 42, 60, 57, 50], perf: 1.6, rank: 70, ask: 1.05, views: [0, 0], report: 'Switch-hitter who puts everything in play and can handle shortstop.' },
  { name: 'Obadiah Schreyer', pos: 'SP', lvl: 'JUCO', cls: 'SO', yr: 2027, school: ['Yavapai College', 'AZ'], commit: 'Arizona State', age: 20.4, body: [74, 192], bt: ['L', 'L'], tools: [50, 55, 52, 55, 52, 58], pitches: 'CB56 CH54', perf: 1.6, rank: 84, ask: 1.0, views: [0, 0], med: { effort: 3 }, report: 'Lefty with feel for a curveball and changeup. Velocity is still coming.' },
  { name: 'Gideon Marchetti', pos: '1B', lvl: 'NCAA_D3', cls: 'JR', yr: 2027, school: ['Trinity (TX)', 'TX'], age: 21.4, body: [76, 235], bt: ['L', 'R'], tools: [42, 54, 62, 60, 28, 42, 45], perf: 2.6, rank: 190, ask: 0.8, views: [-10, -10], report: 'The exit velocities would lead most Power 4 lineups. Nobody knows how the bat handles 95.' },
  // ---------- 2027 class: high school bats ----------
  { name: 'Jaxon Deveraux-Hill', pos: 'SS', lvl: HS, cls: 'SR', yr: 2027, school: ['Palmetto Ridge HS', 'FL'], commit: 'Florida State', age: 17.6, body: [75, 185], bt: ['L', 'R'], tools: [54, 48, 60, 57, 60, 57, 62], perf: 2.4, rank: 3, ask: 1.05, views: [10, 5], summer: 'SHOWCASE', makeup: 'Coach\'s son. Handles showcase attention without changing his approach.', report: 'The highest ceiling in the class. Won\'t turn 18 until after the draft, already hits balls 108 and glides at shortstop.' },
  { name: 'Mateo Quintanilla', pos: 'CF', lvl: HS, cls: 'SR', yr: 2027, school: ['Rio Vista Prep', 'TX'], commit: 'Texas', age: 18.0, body: [73, 188], bt: ['R', 'R'], tools: [52, 48, 54, 50, 70, 62, 58], perf: 2.2, rank: 8, ask: 1.15, views: [5, 5], summer: 'SHOWCASE', report: 'Runs a 6.35 and takes direct routes. Bat speed improved every month of the summer.' },
  { name: 'Brooks Hallandale', pos: '3B', lvl: HS, cls: 'SR', yr: 2027, school: ['Canyon Oaks HS', 'CA'], commit: 'UCLA', age: 18.3, body: [76, 212], bt: ['R', 'R'], tools: [47, 50, 65, 60, 42, 50, 62], perf: 2.3, rank: 14, ask: 1.2, views: [5, 0], summer: 'SHOWCASE', report: 'Pro body already. Peak exit velocity of 110 at the summer showcases and an arm that touched 94 across the diamond.' },
  { name: 'Donovan Eastlake', pos: 'COF', lvl: HS, cls: 'SR', yr: 2027, school: ['Peachtree Central HS', 'GA'], commit: 'Georgia', age: 18.9, body: [75, 210], bt: ['L', 'L'], tools: [45, 48, 62, 57, 48, 48, 55], perf: 2.8, rank: 25, ask: 1.25, views: [0, 10], summer: 'SHOWCASE', report: 'Hit .580 as a junior against ordinary pitching. He will be 19 on draft day, so the model takes some off.' },
  { name: 'Elias Brightwater', pos: 'C', lvl: HS, cls: 'SR', yr: 2027, school: ['Cedar Hollow HS', 'NC'], commit: 'NC State', age: 18.1, body: [73, 200], bt: ['L', 'R'], tools: [48, 52, 52, 50, 42, 52, 58, 55, 56, 52], perf: 1.9, rank: 32, ask: 1.35, views: [0, 0], summer: 'SHOWCASE', makeup: 'Straight-A student with a firm commitment.', report: 'Left-handed hitting catcher with soft hands. The history of prep catchers is the main argument against.' },
  { name: 'Rowan Castlebury', pos: 'SS', lvl: HS, cls: 'SR', yr: 2027, school: ['North Prairie HS', 'MN'], commit: 'Minnesota', age: 17.9, body: [74, 175], bt: ['R', 'R'], tools: [48, 46, 50, 48, 58, 58, 56], perf: 2.3, rank: 54, ask: 1.4, views: [-5, 0], summer: 'SHOWCASE', report: 'Three-sport athlete from a cold-weather state with few at-bats against good pitching. Lots of room to grow.' },
  { name: 'Tyrese Vanterpool', pos: '2B', lvl: HS, cls: 'SR', yr: 2027, school: ['Bayou Academy', 'LA'], commit: 'LSU', age: 18.2, body: [70, 175], bt: ['L', 'R'], tools: [58, 55, 40, 42, 58, 52, 45], perf: 2.4, rank: 58, ask: 1.8, views: [-5, -5], summer: 'SHOWCASE', report: 'Best pure bat-to-ball of the prep hitters. Expected to get to campus unless a club goes well over slot.' },
  { name: 'Augustin Pelletreau', pos: 'COF', lvl: HS, cls: 'SR', yr: 2027, school: ['Granite State Prep', 'NH'], commit: 'Vanderbilt', age: 18.4, body: [76, 205], bt: ['R', 'R'], tools: [42, 47, 60, 55, 50, 50, 58], perf: 2.1, rank: 79, ask: 1.9, views: [0, 5], summer: 'SHOWCASE', report: 'Big raw power, long levers and a strong commitment. A summer of wood-bat strikeouts gives some clubs pause.' },
  // ---------- 2027 class: high school arms ----------
  { name: 'Lincoln Aldermoor', pos: 'SP', lvl: HS, cls: 'SR', yr: 2027, school: ['Magnolia Trace HS', 'TX'], commit: 'Texas A&M', age: 18.2, body: [77, 215], bt: ['R', 'R'], tools: [66, 58, 58, 48, 57, 48], pitches: 'SL60 CB52 CH48', perf: 1.9, rank: 5, ask: 1.1, views: [5, 5], summer: 'SHOWCASE', med: { effort: 3, velo: 1.5 }, makeup: 'Runs his own throwing program.', report: 'Sits 95 and has touched 99, with a slider that already plays. The best prep arm in several years.' },
  { name: 'Santiago Bellacourt', pos: 'SP', lvl: HS, cls: 'SR', yr: 2027, school: ['Coral Shores HS', 'FL'], commit: 'Miami (FL)', age: 17.7, body: [75, 190], bt: ['L', 'L'], tools: [58, 58, 55, 50, 55, 55], pitches: 'CB60 CH53', perf: 1.8, rank: 12, ask: 1.2, views: [5, 0], summer: 'SHOWCASE', med: { effort: 2 }, report: 'Projectable lefty with a loose arm and a big curveball. Gained three ticks since last summer and there is more in there.' },
  { name: 'Hudson Rookstool', pos: 'SP', lvl: HS, cls: 'SR', yr: 2027, school: ['Sierra Mesa HS', 'CA'], commit: 'Stanford', age: 18.5, body: [74, 200], bt: ['R', 'R'], tools: [58, 64, 57, 43, 57, 48], pitches: 'SW60 SP50', perf: 1.6, rank: 29, ask: 1.6, views: [-5, 0], summer: 'SHOWCASE', med: { effort: 4, velo: 3.1, counts: [109, 112] }, report: 'Outlier ride at the top of the zone. The jump in velocity and two starts over 105 pitches are worth asking about.' },
  { name: 'Callum Whitestaff', pos: 'SP', lvl: HS, cls: 'SR', yr: 2027, school: ['Shenandoah Valley HS', 'VA'], commit: 'Virginia', age: 18.0, body: [78, 205], bt: ['R', 'R'], tools: [56, 52, 65, 45, 50, 45], pitches: 'SL54 CH50', perf: 1.5, rank: 43, ask: 1.5, views: [5, 0], summer: 'SHOWCASE', med: { effort: 2 }, report: 'Six-foot-six with extension to match. Needs innings and a third pitch.' },
  { name: 'Ezekiel Thornbury', pos: 'SP', lvl: HS, cls: 'SR', yr: 2027, school: ['Copper Basin HS', 'AZ'], commit: 'Arizona', age: 18.7, body: [73, 188], bt: ['R', 'R'], tools: [63, 54, 48, 40, 55, 42], pitches: 'SL55', perf: 1.6, rank: 66, ask: 1.4, views: [-5, -10], summer: 'SHOWCASE', med: { effort: 6, velo: 3.8, counts: [106, 110, 118], inj: [[2025, 'Shoulder impingement', 2]] }, report: 'Has hit 98 with a violent finish. Effort and workload point to the bullpen.' },
  { name: 'Desmond Okafor-Lyle', pos: 'SP', lvl: 'SHOWCASE', cls: 'SR', yr: 2027, school: ['Northeast Elite travel team', 'NY'], commit: 'Duke', age: 17.8, body: [75, 185], bt: ['L', 'L'], tools: [52, 52, 52, 52, 48, 58], pitches: 'CH56 CB50', perf: 1.2, rank: 110, ask: 2.2, views: [0, 0], med: { effort: 2 }, report: 'Skipped his school season to pitch on the national circuit. A strong student who will take a big number to sign.' },
  // ---------- 2028 class ----------
  { name: 'Sterling Hargreave', pos: 'SP', lvl: D1, cls: 'SO', yr: 2028, school: ['Virginia', 'ACC'], age: 20.1, body: [76, 212], bt: ['R', 'R'], tools: [64, 58, 57, 54, 57, 50], pitches: 'SL60 CH54 CB50', perf: 1.8, views: [0, 0], med: { effort: 3 }, report: 'Took over Friday nights as a freshman. Early favorite to be the first college arm taken in 2028.' },
  { name: 'Kai Montressor', pos: 'COF', lvl: D1, cls: 'SO', yr: 2028, school: ['Arizona State', 'Big 12'], age: 19.9, body: [75, 220], bt: ['L', 'L'], tools: [52, 56, 65, 62, 42, 46, 50], perf: 2.1, views: [0, 0], report: 'Broke the school freshman home run record. Knows the strike zone as well as anyone his age.' },
  { name: 'Felix Ardenholt', pos: 'SS', lvl: D1, cls: 'SO', yr: 2028, school: ['Auburn', 'SEC'], age: 20.0, body: [72, 185], bt: ['R', 'R'], tools: [58, 54, 45, 46, 58, 60, 55], perf: 1.4, views: [0, 5], report: 'Up-the-middle defender with a quiet swing. Hit .330 as a freshman in the SEC.' },
  { name: 'Barrett Solomonsen', pos: 'RP', lvl: D1, cls: 'SO', yr: 2028, school: ['Florida Atlantic', 'American'], age: 20.4, body: [74, 210], bt: ['R', 'R'], tools: [64, 57, 52, 42, 62, 46], pitches: 'SL58', perf: 1.6, views: [0, 0], med: { effort: 4 }, report: 'Closer as a freshman. The staff wants to see whether he can start.' },
  { name: 'Ignacio Treviso', pos: 'C', lvl: 'JUCO', cls: 'FR', yr: 2028, school: ['Central Arizona College', 'AZ'], commit: 'Arizona State', elite: true, age: 18.9, body: [71, 195], bt: ['R', 'R'], tools: [46, 48, 48, 45, 38, 55, 62, 58, 62, 52], perf: 1.0, views: [0, 0], report: 'Pop times under 1.90 and quick feet. Learning to call games.' },
  { name: 'Cassius Wetherington', pos: 'SS', lvl: HS, cls: 'JR', yr: 2028, school: ['Live Oak Collegiate', 'TX'], commit: 'TCU', age: 17.0, body: [74, 178], bt: ['R', 'R'], tools: [54, 50, 58, 54, 58, 55, 60], perf: 2.2, views: [5, 10], summer: 'SHOWCASE', report: 'Played up a year all summer and looked like he belonged. The early name to know in the 2028 prep class.' },
  { name: 'Leopold Vickersham', pos: 'SP', lvl: HS, cls: 'JR', yr: 2028, school: ['Blue Heron HS', 'GA'], commit: 'Georgia Tech', age: 17.2, body: [76, 195], bt: ['R', 'R'], tools: [63, 56, 57, 46, 55, 48], pitches: 'SL57 CH50', perf: 1.8, views: [5, 0], summer: 'SHOWCASE', med: { effort: 3 }, report: 'Already 93 to 95 with an easy finish.' },
  { name: 'Amari Stonecipher', pos: 'CF', lvl: HS, cls: 'JR', yr: 2028, school: ['Foothill Christian', 'CA'], commit: 'USC', age: 16.9, body: [72, 170], bt: ['L', 'L'], tools: [55, 52, 42, 42, 66, 60, 48], perf: 2.0, views: [0, 0], summer: 'SHOWCASE', report: 'Leadoff type with plus speed and a flat swing. One of the youngest players in the class.' },
  // ---------- 2029 class ----------
  { name: 'Orion Balthazar', pos: 'SP', lvl: D1, cls: 'FR', yr: 2029, school: ['Oklahoma', 'SEC'], age: 18.9, body: [77, 218], bt: ['R', 'R'], tools: [66, 58, 60, 48, 57, 46], pitches: 'SL58 CH50', perf: 0.9, views: [0, 5], med: { effort: 3 }, report: 'Turned down seven figures out of high school. Touched 98 in fall ball.' },
  { name: 'Lucian Farnsby', pos: '3B', lvl: D1, cls: 'FR', yr: 2029, school: ['Ole Miss', 'SEC'], age: 19.2, body: [74, 210], bt: ['L', 'R'], tools: [53, 55, 58, 57, 40, 50, 55], perf: 1.0, views: [0, 0], report: 'Won the third-base job in his first week. Left-handed power with a good eye.' },
  { name: 'Jericho Wainscott', pos: '2B', lvl: D1, cls: 'FR', yr: 2029, school: ['Cal State Fullerton', 'Big West'], age: 18.8, body: [70, 172], bt: ['S', 'R'], tools: [60, 56, 35, 38, 58, 56, 45], perf: 1.2, views: [0, 0], report: 'Switch-hitting table-setter who struck out nine times all fall.' },
  { name: 'Zander Kowalchuk', pos: '1B', lvl: HS, cls: 'SO', yr: 2029, school: ['Lakeshore Catholic', 'OH'], commit: 'Ohio State', age: 16.2, body: [76, 220], bt: ['L', 'L'], tools: [46, 52, 66, 60, 28, 45, 48], perf: 2.4, views: [0, 0], summer: 'SHOWCASE', report: 'Grown-man strength as a sophomore. Hit a ball 107 at a national event.' },
  { name: 'Malakai Dressander', pos: 'SS', lvl: HS, cls: 'SO', yr: 2029, school: ['Silver Sage HS', 'NV'], commit: 'Arizona', age: 16.0, body: [73, 165], bt: ['R', 'R'], tools: [53, 48, 54, 50, 62, 58, 58], perf: 2.0, views: [5, 5], summer: 'SHOWCASE', report: 'Long, loose and still growing. Actions at shortstop are advanced for 16.' },
  { name: 'Phineas Coltrane-Webb', pos: 'SP', lvl: 'SHOWCASE', cls: 'SO', yr: 2029, school: ['Carolina Prospects travel team', 'SC'], commit: 'South Carolina', age: 16.4, body: [75, 180], bt: ['L', 'L'], tools: [58, 55, 55, 50, 53, 55], pitches: 'CB57 CH52', perf: 1.1, views: [0, 0], med: { effort: 2 }, report: 'Lefty already up to 92 with a repeatable delivery.' },
];

const PITCH: Record<string, { type: PitchType; dv: number; ivb: number; hb: number; spin: number; whiff: number }> = {
  SL: { type: 'Slider', dv: -9, ivb: 2, hb: -5, spin: 2450, whiff: 35 }, SW: { type: 'Sweeper', dv: -12, ivb: 1, hb: -15, spin: 2600, whiff: 34 },
  CB: { type: 'Curveball', dv: -15, ivb: -11, hb: -8, spin: 2550, whiff: 32 }, CH: { type: 'Changeup', dv: -9, ivb: 7, hb: 14, spin: 1750, whiff: 32 },
  CT: { type: 'Cutter', dv: -5, ivb: 9, hb: -2, spin: 2400, whiff: 26 }, SP: { type: 'Splitter', dv: -8, ivb: 3, hb: 11, spin: 1350, whiff: 37 },
};

const isHs = (l: Level) => l === 'HS_PREP' || l === 'SHOWCASE';

/** Metrics that would earn `future` once the engine adds growth back on. */
function invert(row: Row, c: Component, future: number, tracking: Record<string, number>) {
  const def = COMPONENTS[c];
  const kind = row.pitches ? 'pitcher' : 'hitter';
  const present = clamp(future - def.growth * projectionYears(row.age), 21, 79);
  const outfielder = row.pos === 'CF' || row.pos === 'COF';
  for (const m of def.metrics ?? []) {
    if (c === 'arm' && (m.key === 'ofVelo') !== outfielder) continue;
    const b = m.vs === 'd1' ? base.d1Tracking[kind][m.key] : base.mlbTracking[kind][m.key];
    const z = (present - (m.vs === 'd1' ? 50 - AMATEUR_SKILL_OFFSET : 50)) / 10 + noise(0.12);
    const digits = ['spinRate', 'spinEff'].includes(m.key) ? 0 : ['sixty', 'homeToFirst', 'popTime'].includes(m.key) ? 2 : 1;
    let x = b.mean + (m.sign ?? 1) * z * b.sd;
    if (m.key === 'spinEff') x = Math.min(99, x);
    if (m.key === 'barrelPct') x = Math.max(2, x);
    tracking[m.key] = round(x, digits);
  }
}

function statLine(row: Row, level: Level, perf: number, n: number): StatLine {
  const kind = row.pitches ? 'pitcher' : 'hitter';
  const [school, place] = row.school;
  const line: StatLine = { level, label: level === 'CAPE_COD' ? 'Summer 2026' : level === 'SHOWCASE' ? '2026 circuit' : '2026', n, stats: {} };
  if (level === 'NCAA_D1') Object.assign(line, { conference: place, school });
  else if (level !== 'CAPE_COD') line.state = place;
  if (row.elite) line.elite = true;
  const tier = base.tiers[tierKeyFor(line, DEFAULT_TRANSLATION)][kind];
  const [contact, discipline, , power] = row.tools;
  const tilt: Record<string, number> = kind === 'hitter'
    ? { avg: (contact - 51) / 14, kPct: (contact - 50) / 9, bbPct: (discipline - 52) / 8, iso: (power - 51) / 9 }
    : { kPct: (row.tools[4] - 55) / 9, bbPct: (row.tools[3] - 51) / 8, fip: 0, era: 0, whip: (row.tools[3] - 51) / 12 };
  const at = (s: string) => {
    const cfg = DEFAULT_TRANSLATION.stats[kind][s];
    return tier[s].mean + cfg.sign * clamp(0.62 * perf + 0.6 * (tilt[s] ?? 0) + noise(0.25), -2, 2.6) * tier[s].sd;
  };
  if (kind === 'hitter') {
    const avg = at('avg'), iso = Math.max(0.03, at('iso')), bbPct = Math.max(3, at('bbPct'));
    const obp = avg + (bbPct / 100) * (1 - avg) + 0.018;
    Object.assign(line.stats, { avg: round(avg, 3), obp: round(obp, 3), slg: round(avg + iso, 3), iso: round(iso, 3), kPct: round(Math.max(3, at('kPct')), 1), bbPct: round(bbPct, 1) });
    line.extra = { hr: Math.round((iso * n * 0.86) / 3.9), sb: Math.round((n / 60) * Math.max(0, (row.tools[4] - 40) / 5)) };
  } else {
    const fip = Math.max(1.2, at('fip')), whip = Math.max(0.65, at('whip'));
    Object.assign(line.stats, { era: round(Math.max(0.6, at('era')), 2), fip: round(fip, 2), whip: round(whip, 2), kPct: round(at('kPct'), 1), bbPct: round(Math.max(3, at('bbPct')), 1) });
    line.extra = { so: Math.round((line.stats.kPct / 100) * n * (3 + whip)) };
  }
  return line;
}

function build(row: Row): Prospect {
  const kind = row.pitches ? 'pitcher' : 'hitter';
  const order = kind === 'pitcher' ? PITCHER_TOOLS : row.pos === 'C' ? [...HITTER_TOOLS, ...CATCHER_TOOLS] : HITTER_TOOLS;
  if (row.tools.length !== order.length) throw new Error(`${row.name}: expected ${order.length} tools`);
  const tracking: Record<string, number> = {};
  const scoutGrades: Prospect['scoutGrades'] = {};
  const gap = isHs(row.lvl) ? 15 : row.lvl === 'JUCO' ? 10 : 7;
  order.forEach((c, i) => {
    const future = row.tools[i];
    if (COMPONENTS[c].metrics && !(c === 'arm' && row.pos === 'C')) invert(row, c, future, tracking);
    else scoutGrades[c] = { p: roundGrade(Math.max(25, future - gap)), f: roundGrade(future) };
  });
  if (tracking.maxEv) tracking.maxEv = Math.max(tracking.maxEv, round(tracking.ev90 + 2.5, 1));
  if (tracking.zContactPct) tracking.zContactPct = Math.min(97, Math.max(tracking.zContactPct, round(tracking.contactPct + 3, 1)));
  if (tracking.fbVeloMax) tracking.fbVeloMax = Math.max(tracking.fbVeloMax, round(tracking.fbVeloAvg + 2, 1));
  if (kind === 'hitter') tracking.attackAngle = round(9 + (row.tools[3] - 50) / 5 + noise(1.5), 1);
  if (kind === 'pitcher') {
    tracking.releaseHeight = round(5.9 + (row.body[0] - 74) * 0.05 - (row.tools[2] - 50) * 0.02 + noise(0.15), 1);
    tracking.spinAxis = Math.round(row.bt[1] === 'L' ? 150 + noise(8) : 210 + noise(8));
  }

  let arsenal: Pitch[] | undefined;
  if (row.pitches) {
    const arm = row.bt[1] === 'L' ? -1 : 1;
    const specs = row.pitches.split(' ').map((s) => ({ d: PITCH[s.slice(0, 2)], f: Number(s.slice(2)) }));
    const share = specs.map((s) => Math.max(5, s.f - 35));
    const secondary = specs.length === 1 ? 42 : 46;
    const sum = share.reduce((a, b) => a + b, 0);
    const fbFuture = roundGrade((row.tools[0] + row.tools[1]) / 2);
    const used = share.map((x) => Math.round((x / sum) * secondary));
    arsenal = [
      { type: '4-Seam', velo: tracking.fbVeloAvg, ivb: tracking.ivb, hb: round(arm * tracking.hbAbs, 1), spin: tracking.spinRate, usage: 100 - used.reduce((a, b) => a + b, 0), whiff: round(22 + (fbFuture - 50) * 0.5, 0), present: roundGrade(fbFuture - gap * 0.6), future: fbFuture },
      ...specs.map(({ d, f }, i): Pitch => ({
        type: d.type, velo: round(tracking.fbVeloAvg + d.dv + noise(0.8), 1), ivb: round(d.ivb + noise(1), 1), hb: round(arm * (d.hb + noise(1.2)), 1),
        spin: Math.round((d.spin + (f - 50) * 8 + noise(60)) / 10) * 10, usage: used[i], whiff: Math.round(d.whiff + (f - 52) * 0.7), present: roundGrade(f - gap), future: roundGrade(f),
      })),
    ];
  }

  const volume = kind === 'hitter'
    ? { main: row.lvl === HS ? 118 : row.lvl === 'SHOWCASE' ? 95 : 268, summer: row.summer === 'CAPE_COD' ? 135 : 72 }
    : row.pos === 'RP' ? { main: 34, summer: 12 } : { main: row.lvl === HS ? 58 : row.lvl === 'SHOWCASE' ? 41 : row.pos === 'SWG' ? 52 : 88, summer: 16 };
  // 2029 collegians have not played a college game yet, so their line is from their last high school season.
  const freshman = row.lvl === D1 && row.cls === 'FR';
  const jitter = (n: number) => Math.round(n * (0.92 + rand() * 0.16));
  const lines = freshman
    ? [{ ...statLine({ ...row, school: [row.school[0], HOME[row.name]] }, 'HS_PREP', row.perf + 1, jitter(kind === 'hitter' ? 118 : 58)) }]
    : [statLine(row, row.lvl, row.perf, jitter(volume.main))];
  if (row.summer) lines.push(statLine(row, row.summer, row.perf - 0.8, jitter(volume.summer)));

  const [school, place] = row.school;
  const p: Prospect = {
    id: 'demo-' + row.name.toLowerCase().replace(/[^a-z]+/g, '-'), name: row.name, source: 'demo', draftYear: row.yr, classYear: row.cls, level: row.lvl, kind, position: row.pos, school,
    ...(row.lvl === D1 ? { conference: place } : { state: place }), ...(row.commit && { commitment: row.commit }),
    bats: row.bt[0], throws: row.bt[1], age: row.age, heightIn: row.body[0], weightLbs: row.body[1], lines, tracking,
    ...(arsenal && { arsenal }), scoutGrades, ...(row.rank && { industryRank: row.rank, askMultiplier: row.ask }),
    medical: { effort: row.med?.effort ?? 3, ...(row.med?.velo && { veloDelta: row.med.velo }), ...(row.med?.counts && { pitchCounts: row.med.counts }), injuries: (row.med?.inj ?? []).map(([year, what, severity]) => ({ year, what, severity })) },
    ...(row.makeup && { makeup: row.makeup }), report: row.report,
  };
  if (row.views) {
    const fv = roundGrade(evaluate(p, base, DEFAULT_TRANSLATION, DEFAULT_WEIGHTS).fv);
    p.perspectives = { scout: clamp(fv + row.views[0], 30, 75), crosschecker: clamp(fv + row.views[1], 30, 75) };
  }
  return p;
}

/** Home states of the incoming freshmen. */
const HOME: Record<string, string> = { 'Orion Balthazar': 'OK', 'Lucian Farnsby': 'TN', 'Jericho Wainscott': 'CA' };

const prospects = ROWS.map(build);
writeFileSync(new URL('../src/data/prospects.json', import.meta.url), JSON.stringify(prospects, null, 1) + '\n');

const ranked = prospects.map((p) => ({ p, ev: evaluate(p, base, DEFAULT_TRANSLATION, DEFAULT_WEIGHTS) })).sort((a, b) => b.ev.fv - a.ev.fv);
console.log(`${prospects.length} prospects written`);
for (const { p, ev } of ranked)
  console.log(p.name.padEnd(24), p.position.padEnd(3), p.level.padEnd(9), p.draftYear, 'FV', ev.fv.toFixed(1), 'P', ev.present.toFixed(0), 'tools', ev.parts.tools?.toFixed(1), 'raw', ev.translation.rawScore?.toFixed(0), 'd1e', ev.translation.d1eScore?.toFixed(0), 'adj', ev.riskAdjustedFv.toFixed(1), ev.risk.padEnd(8), ev.eta, 'ind', p.industryRank ?? '-', ev.fits[0] && `${ev.fits[0].archetype.short} ${ev.fits[0].fit.toFixed(0)}%`, JSON.stringify(p.lines[0].stats));

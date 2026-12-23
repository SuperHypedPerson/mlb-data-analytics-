export type Level = 'NCAA_D1' | 'NCAA_D2' | 'NCAA_D3' | 'JUCO' | 'HS_PREP' | 'CAPE_COD' | 'SHOWCASE';
export type Kind = 'hitter' | 'pitcher';
export type Position = 'C' | '1B' | '2B' | '3B' | 'SS' | 'CF' | 'COF' | 'SP' | 'RP' | 'SWG';
export type ClassYear = 'FR' | 'SO' | 'JR' | 'SR';
export type Source = 'demo' | 'prospects' | 'amateur';
export type TierKey = 'P4' | 'CAPE' | 'MID' | 'JUCO_ELITE' | 'JUCO' | 'D2' | 'D3' | 'SHOWCASE' | 'HS';

export type HitterComponent =
  | 'contact' | 'discipline' | 'rawPower' | 'gamePower' | 'run' | 'field' | 'arm' | 'receiving' | 'popTime' | 'gameCalling';
export type PitcherComponent =
  | 'velocity' | 'movement' | 'release' | 'secondaries' | 'command' | 'whiff' | 'durability' | 'deception';
export type Component = HitterComponent | PitcherComponent;

export interface StatLine {
  level: Level;
  label: string;
  conference?: string;
  school?: string;
  state?: string;
  /** Elite JUCO programs are Tier 2; the rest take a larger discount. */
  elite?: boolean;
  /** Plate appearances for hitters, innings for pitchers. */
  n: number;
  stats: Record<string, number>;
  extra?: Record<string, number>;
}

export type PitchType = '4-Seam' | 'Sinker' | 'Cutter' | 'Slider' | 'Sweeper' | 'Curveball' | 'Changeup' | 'Splitter';
export interface Pitch {
  type: PitchType;
  velo: number;
  ivb: number;
  hb: number;
  spin: number;
  usage: number;
  whiff: number;
  present: number;
  future: number;
}

export interface GradePair { p: number; f: number }

export type Verdict = 'likely' | 'bubble' | 'unlikely';
/** Written by data_pipeline/processors/draft_model.py. */
export interface DraftOutlook {
  /**
   * `stats` predicts from a college stat line and `rank` from a high school scouting rank. `roster` and `event` are the
   * draft rate of past showcase players: those left off the ranking, or those in the All-American Game.
   */
  basis: 'stats' | 'rank' | 'roster' | 'event';
  chance: number;
  topTen?: number;
  verdict: Verdict;
  group?: string;
  bars: { stat: string; value: number; bar: number; typical: number; clears: boolean }[];
  why: { label: string; effect: number }[];
  /** Drafted before, but went back to school. */
  lastPick?: { year: number; round: string } | null;
  /** High school only: place on the ranking behind the chance, and every public list the player is on. */
  rank?: number;
  lists?: { label: string; url?: string; rank?: number }[];
  /** A publication's own 20 to 80 grades. Shown with credit and never used in a score. */
  tools?: { by: string; url: string; grades: Record<string, number> };
  /** Totals from showcases MLB scored. Usually one or two games. */
  showcase?: {
    hitting?: { pa: number; ab: number; h: number; hr: number; bb: number; so: number };
    pitching?: { outs: number; h: number; er: number; bb: number; so: number };
  };
}

export interface Prospect {
  id: string;
  name: string;
  source: Source;
  draftYear: number;
  classYear: ClassYear;
  level: Level;
  kind: Kind;
  position: Position;
  school: string;
  conference?: string;
  state?: string;
  commitment?: string;
  bats?: string;
  throws?: string;
  age: number;
  ageEstimated?: boolean;
  heightIn?: number;
  weightLbs?: number;
  lines: StatLine[];
  tracking: Record<string, number>;
  arsenal?: Pitch[];
  /** Grades only a scout can give: fielding, receiving, game calling, deception. */
  scoutGrades?: Partial<Record<Component, GradePair>>;
  perspectives?: { scout: number; crosschecker: number };
  /** Projected overall pick in the industry. Sets slot-based bonus expectations and availability. */
  industryRank?: number;
  /** Expected bonus as a multiple of the slot at industryRank. */
  askMultiplier?: number;
  medical?: { effort: number; veloDelta?: number; pitchCounts?: number[]; injuries: { year: number; what: string; severity: 1 | 2 | 3 }[] };
  draft?: DraftOutlook;
  makeup?: string;
  report?: string;
}

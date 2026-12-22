/**
 * Scouting department: 20-80 tool grades, position-weighted FV and archetype fit.
 *
 * Present grade of a tool = 50 + 10z, where z compares its metrics with MLB players. Bat-to-ball, approach
 * and strike-throwing are measured against amateurs, so they are compared with D1 regulars instead and then
 * marked down by AMATEUR_SKILL_OFFSET. Future grade = present + growth per year x years left before age 26.
 */
import type { Baselines } from '../data/baselines.ts';
import type { Component, GradePair, Position, Prospect } from '../types.ts';
import { debutRate, durabilityScore, eta, projectionSD, riskAdjust, riskLevel, type RiskLevel } from './riskEngine.ts';
import { clamp, d1eToPro, translateProspect, zScore, type Translation, type TranslationConfig } from './translationEngine.ts';

export const AMATEUR_SKILL_OFFSET = 12;
const PEAK_AGE = 26;

interface MetricDef { key: string; w: number; sign?: 1 | -1; vs?: 'd1' }
interface ComponentDef { label: string; hint: string; growth: number; metrics?: MetricDef[] }

export const COMPONENTS: Record<Component, ComponentDef> = {
  contact: { label: 'Contact', hint: 'Contact%, Z-Contact%, Whiff%', growth: 2.2, metrics: [{ key: 'contactPct', w: 0.35, vs: 'd1' }, { key: 'zContactPct', w: 0.3, vs: 'd1' }, { key: 'whiffPct', w: 0.35, sign: -1, vs: 'd1' }] },
  discipline: { label: 'Discipline', hint: 'Chase%', growth: 2.1, metrics: [{ key: 'chasePct', w: 1, sign: -1, vs: 'd1' }] },
  rawPower: { label: 'Raw power', hint: 'EV90, Max EV, bat speed', growth: 1.4, metrics: [{ key: 'ev90', w: 0.5 }, { key: 'maxEv', w: 0.3 }, { key: 'batSpeed', w: 0.2 }] },
  gamePower: { label: 'Game power', hint: 'Barrel%, pull air%, HR/FB', growth: 2.2, metrics: [{ key: 'barrelPct', w: 0.6, vs: 'd1' }, { key: 'pullAirPct', w: 0.25 }, { key: 'hrFb', w: 0.15 }] },
  run: { label: 'Run', hint: 'Sprint speed, 60-yard, home to first', growth: -0.3, metrics: [{ key: 'sprintSpeed', w: 0.5 }, { key: 'sixty', w: 0.35, sign: -1 }, { key: 'homeToFirst', w: 0.15, sign: -1 }] },
  field: { label: 'Field', hint: 'Scout grade: range, hands, OAA proxy', growth: 0 },
  arm: { label: 'Arm', hint: 'Infield or outfield throwing velocity', growth: 0.4, metrics: [{ key: 'infVelo', w: 1 }, { key: 'ofVelo', w: 1 }] },
  receiving: { label: 'Receiving', hint: 'Scout grade: framing and blocking', growth: 0 },
  popTime: { label: 'Pop time', hint: 'Catch to tag at second base', growth: 0.8, metrics: [{ key: 'popTime', w: 1, sign: -1 }] },
  gameCalling: { label: 'Game calling', hint: 'Scout grade', growth: 0 },
  velocity: { label: 'Velocity', hint: 'Fastball average and max', growth: 1.3, metrics: [{ key: 'fbVeloAvg', w: 0.65 }, { key: 'fbVeloMax', w: 0.35 }] },
  movement: { label: 'Pitch shape', hint: 'IVB, HB, spin rate, spin efficiency', growth: 0.5, metrics: [{ key: 'ivb', w: 0.5 }, { key: 'spinRate', w: 0.25 }, { key: 'hbAbs', w: 0.15 }, { key: 'spinEff', w: 0.1 }] },
  release: { label: 'VAA & extension', hint: 'Vertical approach angle, extension', growth: 0.4, metrics: [{ key: 'vaa', w: 0.5 }, { key: 'extension', w: 0.5 }] },
  secondaries: { label: 'Secondaries', hint: 'Best two non-fastball grades', growth: 0 },
  command: { label: 'Command', hint: 'Zone%, strike%, first-pitch strike%', growth: 2.1, metrics: [{ key: 'zonePct', w: 0.4, vs: 'd1' }, { key: 'strikePct', w: 0.35, vs: 'd1' }, { key: 'fpsPct', w: 0.25, vs: 'd1' }] },
  whiff: { label: 'Bat-missing', hint: 'Whiff%, CSW%', growth: 1.9, metrics: [{ key: 'whiffPct', w: 0.5, vs: 'd1' }, { key: 'cswPct', w: 0.5, vs: 'd1' }] },
  durability: { label: 'Durability', hint: 'Frame, effort, workload, injuries', growth: 0 },
  deception: { label: 'Deception', hint: 'Scout grade: deception and sequencing', growth: 0 },
};

export const POSITIONS: Position[] = ['C', '1B', '2B', '3B', 'SS', 'CF', 'COF', 'SP', 'RP', 'SWG'];
export const POSITION_LABEL: Record<Position, string> = {
  C: 'Catcher', '1B': 'First base', '2B': 'Second base', '3B': 'Third base', SS: 'Shortstop', CF: 'Center field',
  COF: 'Corner outfield', SP: 'Starter', RP: 'Reliever', SWG: 'Swingman',
};
/** FV points for scarcity. The same bat is worth more at shortstop than at first base. */
export const POSITION_PREMIUM: Record<Position, number> = { C: 2, '1B': -3, '2B': 0, '3B': 0.5, SS: 2.5, CF: 1.5, COF: -1, SP: 1, RP: -5, SWG: -2 };

export type Weights = Partial<Record<Component, number>>;
export type PositionWeights = Record<Position, Weights>;

export const DEFAULT_WEIGHTS: PositionWeights = {
  C: { contact: 14, discipline: 10, rawPower: 9, gamePower: 11, run: 1, field: 8, arm: 12, receiving: 17, popTime: 10, gameCalling: 8 },
  '1B': { contact: 24, discipline: 18, rawPower: 20, gamePower: 28, run: 2, field: 6, arm: 2 },
  '2B': { contact: 30, discipline: 16, rawPower: 8, gamePower: 14, run: 10, field: 18, arm: 4 },
  '3B': { contact: 22, discipline: 14, rawPower: 15, gamePower: 20, run: 4, field: 14, arm: 11 },
  SS: { contact: 24, discipline: 12, rawPower: 8, gamePower: 14, run: 11, field: 20, arm: 11 },
  CF: { contact: 22, discipline: 12, rawPower: 9, gamePower: 13, run: 20, field: 18, arm: 6 },
  COF: { contact: 24, discipline: 15, rawPower: 17, gamePower: 23, run: 8, field: 7, arm: 6 },
  SP: { velocity: 18, movement: 14, release: 7, secondaries: 20, command: 21, whiff: 8, durability: 8, deception: 4 },
  RP: { velocity: 26, movement: 17, release: 9, secondaries: 18, command: 9, whiff: 17, durability: 1, deception: 3 },
  SWG: { velocity: 19, movement: 15, release: 8, secondaries: 18, command: 17, whiff: 12, durability: 6, deception: 5 },
};

const LEANS: Record<string, { label: string; note: string; boost: Weights }> = {
  balanced: { label: 'Balanced', note: 'Default weights for each position', boost: {} },
  power: { label: 'Damage & stuff', note: 'Doubles power for hitters, velocity and shape for pitchers', boost: { rawPower: 2, gamePower: 2, velocity: 2, movement: 2, release: 1.5 } },
  skills: { label: 'Hit & command', note: 'Doubles contact, approach and command', boost: { contact: 2, discipline: 2, command: 2.2, secondaries: 1.3 } },
  athletes: { label: 'Athletes & defense', note: 'Doubles run, field, arm and catching', boost: { run: 2, field: 2, arm: 2, receiving: 1.8, popTime: 1.8, durability: 2.5, release: 1.5 } },
};
export const WEIGHT_PRESETS = Object.entries(LEANS).map(([id, l]) => ({
  id, label: l.label, note: l.note,
  weights: Object.fromEntries(
    POSITIONS.map((pos) => [pos, Object.fromEntries(Object.entries(DEFAULT_WEIGHTS[pos]).map(([c, w]) => [c, Math.min(60, Math.round(w * (l.boost[c as Component] ?? 1)))]))]),
  ) as PositionWeights,
}));

export interface Archetype {
  id: string; label: string; short: string; kind: 'hitter' | 'pitcher'; positions: Position[]; note: string;
  weights: Weights;
  /** Minimum future grade. Each missed gate costs 1.5% fit per point, up to 25%. */
  gates?: Weights;
  throws?: 'L';
}
export const ARCHETYPES: Archetype[] = [
  { id: 'five-tool-ss', label: 'Five-Tool Franchise SS', short: 'Five-tool SS', kind: 'hitter', positions: ['SS'], note: 'Impact on both sides of the ball at the hardest position to fill.', weights: { contact: 20, discipline: 8, gamePower: 16, rawPower: 8, run: 15, field: 19, arm: 14 }, gates: { field: 50, run: 45 } },
  { id: 'tto-slugger', label: 'Three-True-Outcomes Slugger', short: 'TTO slugger', kind: 'hitter', positions: ['1B', '3B', 'COF'], note: 'Lives on walks and extra-base damage and accepts the strikeouts.', weights: { rawPower: 30, gamePower: 34, discipline: 22, contact: 8, run: 2, field: 4 }, gates: { rawPower: 55 } },
  { id: 'table-setter', label: 'Table-Setter / Bat-to-Ball Catalyst', short: 'Table-setter', kind: 'hitter', positions: ['2B', 'CF', 'SS'], note: 'Contact, approach and speed at the top of the order.', weights: { contact: 36, discipline: 26, run: 24, field: 10, gamePower: 4 }, gates: { contact: 50, run: 50 } },
  { id: 'defensive-c', label: 'Defense-First Backstop', short: 'Glove-first C', kind: 'hitter', positions: ['C'], note: 'Wins with the glove and the arm. The bat only has to be playable.', weights: { receiving: 30, popTime: 20, arm: 18, gameCalling: 17, contact: 8, gamePower: 7 }, gates: { receiving: 50, contact: 35 } },
  { id: 'frontline-sp', label: 'Power Frontline Starter', short: 'Frontline SP', kind: 'pitcher', positions: ['SP'], note: 'Velocity and ride, two or more plus secondaries, and the frame to carry innings.', weights: { velocity: 24, movement: 14, secondaries: 24, command: 18, durability: 14, whiff: 6 }, gates: { velocity: 55, secondaries: 50 } },
  { id: 'pitch-lab', label: 'High-Spin Pitch-Shape / Lab Arm', short: 'Lab arm', kind: 'pitcher', positions: ['SP', 'RP', 'SWG'], note: 'Outlier shape from an outlier slot. Walks are accepted.', weights: { movement: 36, release: 28, secondaries: 18, whiff: 14, velocity: 4 }, gates: { movement: 52 } },
  { id: 'crafty-lefty', label: 'Crafty Command / Pitchability Lefty', short: 'Crafty lefty', kind: 'pitcher', positions: ['SP', 'SWG'], note: 'Strikes, a changeup and deception instead of velocity.', weights: { command: 44, secondaries: 22, deception: 24, durability: 10 }, gates: { command: 52 }, throws: 'L' },
  { id: 'high-leverage', label: 'High-Leverage Reliever', short: 'Leverage RP', kind: 'pitcher', positions: ['RP', 'SWG'], note: 'Max velocity and one or two pitches that miss bats. No penalty for a missing third pitch.', weights: { velocity: 36, whiff: 32, movement: 18, secondaries: 14 }, gates: { velocity: 55 } },
];

export type Grades = Partial<Record<Component, GradePair>>;

export const projectionYears = (age: number) => clamp(PEAK_AGE - age, 0, 9);

/** Best pitch that is not a fastball counts 60%, the second 40%. */
function secondaryGrades(p: Prospect): GradePair | null {
  const others = (p.arsenal ?? []).filter((x) => x.type !== '4-Seam' && x.type !== 'Sinker');
  if (!others.length) return null;
  const top = (k: 'present' | 'future') => {
    const [a, b] = others.map((x) => x[k]).sort((x, y) => y - x);
    return b == null ? a - 4 : 0.6 * a + 0.4 * b;
  };
  return { p: top('present'), f: top('future') };
}

export function gradeComponent(p: Prospect, c: Component, base: Baselines): GradePair | null {
  if (c === 'secondaries') return secondaryGrades(p);
  if (c === 'durability') {
    const d = durabilityScore(p);
    return d == null ? null : { p: d, f: d };
  }
  const def = COMPONENTS[c];
  let sum = 0, total = 0;
  for (const m of def.metrics ?? []) {
    const x = p.tracking[m.key];
    if (x == null) continue;
    const grade = m.vs === 'd1'
      ? 50 - AMATEUR_SKILL_OFFSET + 10 * zScore(x, base.d1Tracking[p.kind][m.key], m.sign)
      : 50 + 10 * zScore(x, base.mlbTracking[p.kind][m.key], m.sign);
    sum += m.w * grade;
    total += m.w;
  }
  if (!total) return p.scoutGrades?.[c] ?? null;
  const present = clamp(sum / total, 20, 80);
  return { p: present, f: clamp(present + def.growth * projectionYears(p.age), 20, 80) };
}

export const componentsFor = (pos: Position) => Object.keys(DEFAULT_WEIGHTS[pos]) as Component[];

export function gradeAll(p: Prospect, base: Baselines): Grades {
  const out: Grades = {};
  for (const c of componentsFor(p.position)) {
    const g = gradeComponent(p, c, base);
    if (g) out[c] = g;
  }
  return out;
}

/** Weighted mean of the tools we have, plus the share of the total weight they cover. */
export function weightedGrade(grades: Grades, weights: Weights, k: 'p' | 'f') {
  let sum = 0, have = 0, all = 0;
  for (const [c, w] of Object.entries(weights) as [Component, number][]) {
    all += w;
    const g = grades[c];
    if (!g) continue;
    sum += w * g[k];
    have += w;
  }
  return { grade: have ? sum / have : null, coverage: all ? have / all : 0 };
}

/** 0-100%. A weighted future grade of 35 is 0% and 65 is 100%, then gates and position apply. Null if under half the profile is known. */
export function archetypeFit(p: Prospect, grades: Grades, a: Archetype): number | null {
  if (a.kind !== p.kind) return null;
  const { grade, coverage } = weightedGrade(grades, a.weights, 'f');
  if (grade == null || coverage < 0.5) return null;
  let fit = ((grade - 35) / 30) * 100;
  for (const [c, min] of Object.entries(a.gates ?? {}) as [Component, number][]) {
    const g = grades[c];
    if (g && g.f < min) fit -= Math.min(25, (min - g.f) * 1.5);
  }
  if (!a.positions.includes(p.position)) fit *= 0.6;
  if (a.throws && p.throws !== a.throws) fit *= 0.5;
  return clamp(fit, 0, 100);
}

export interface Evaluation {
  translation: Translation;
  grades: Grades;
  present: number;
  fv: number;
  riskAdjustedFv: number;
  upside: number;
  sd: number;
  /** 10th and 90th percentile of the projection. */
  low: number;
  high: number;
  risk: RiskLevel;
  eta: number;
  debutRate: number;
  durability: number | null;
  coverage: number;
  parts: { tools: number | null; performance: number | null; toolShare: number; agePoints: number; premium: number };
  fits: { archetype: Archetype; fit: number }[];
}

/**
 * FV = tool share x weighted tools + performance share x pro-scaled D1E + half the age points + position premium.
 * Tool share is 1 - performanceWeight when every tool is graded and shrinks toward 0 as tools go missing, so
 * a player with only box scores is judged on box scores, with a wider band.
 */
export function evaluate(p: Prospect, base: Baselines, cfg: TranslationConfig, weights: PositionWeights): Evaluation {
  const translation = translateProspect(p, base, cfg);
  const grades = gradeAll(p, base);
  const future = weightedGrade(grades, weights[p.position], 'f');
  const now = weightedGrade(grades, weights[p.position], 'p');
  const performance = translation.d1eScore == null ? null : d1eToPro(translation.d1eScore);
  const toolShare = future.grade == null ? 0 : performance == null ? 1 : (1 - cfg.performanceWeight) * future.coverage;
  const blend = (tools: number | null) => toolShare * (tools ?? 0) + (1 - toolShare) * (performance ?? 0);
  const premium = POSITION_PREMIUM[p.position];
  const agePoints = translation.agePoints / 2;
  const nothing = future.grade == null && performance == null;
  const fv = nothing ? 20 : clamp(blend(future.grade) + agePoints + premium, 20, 80);
  // Performance describes amateur ball, so the present grade leans on tools and never tops FV.
  const present = nothing ? 20 : clamp(Math.min(fv, now.grade == null ? blend(null) - 8 : blend(now.grade)), 20, 80);
  const durability = durabilityScore(p);
  const sd = projectionSD(p, future.coverage, durability);
  return {
    translation, grades, present, fv, sd, durability, coverage: future.coverage,
    riskAdjustedFv: riskAdjust(p, fv),
    upside: clamp(fv + 1.28 * sd + agePoints, 20, 80),
    low: clamp(fv - 1.28 * sd, 20, 80), high: clamp(fv + 1.28 * sd, 20, 80),
    risk: riskLevel(sd), eta: eta(p, fv), debutRate: debutRate(p, fv),
    parts: { tools: future.grade, performance, toolShare, agePoints, premium },
    fits: ARCHETYPES.flatMap((archetype) => {
      const fit = archetypeFit(p, grades, archetype);
      return fit == null ? [] : [{ archetype, fit }];
    }).sort((a, b) => b.fit - a.fit),
  };
}

/** Published grades move in fives. */
export const roundGrade = (g: number) => Math.round(g / 5) * 5;

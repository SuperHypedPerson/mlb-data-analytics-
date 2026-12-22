/** Durability, debut odds, projection spread, risk label and ETA. */
import type { Prospect } from '../types.ts';
import { clamp } from './translationEngine.ts';

export type RiskLevel = 'Low' | 'Moderate' | 'High' | 'Extreme';
export type Demographic = 'HS pitcher' | 'HS hitter' | 'College pitcher' | 'College hitter';

/**
 * Share of signed players who reached MLB, 1996-2011 drafts, rounds 1-5.
 * Counts from SABR, "The Chances of a Drafted Baseball Player Making the Major Leagues".
 */
export const DEBUT_COUNTS: Record<Demographic, [reached: number, signed: number][]> = {
  'HS pitcher': [[97, 162], [52, 113], [33, 80], [28, 88], [24, 62]],
  'HS hitter': [[102, 180], [43, 125], [34, 108], [27, 90], [20, 75]],
  'College pitcher': [[162, 226], [67, 128], [57, 136], [54, 155], [50, 165]],
  'College hitter': [[122, 156], [70, 104], [58, 134], [47, 113], [53, 140]],
};
const BEST_DEBUT_RATE = 122 / 156;

export const isPrep = (p: Pick<Prospect, 'level'>) => p.level === 'HS_PREP' || p.level === 'SHOWCASE';
export const demographic = (p: Pick<Prospect, 'level' | 'kind'>): Demographic => `${isPrep(p) ? 'HS' : 'College'} ${p.kind}`;

/** Talent round implied by FV (52 and up is round 1, 39 and below is round 5), so mock-draft position does not move the odds. */
export function talentRound(fv: number): number {
  const marks = [52, 48, 44.5, 41.5, 39];
  const i = marks.findIndex((m) => fv >= m);
  if (i === 0) return 1;
  if (i < 0) return 5;
  return i + (marks[i - 1] - fv) / (marks[i - 1] - marks[i]);
}

/** Debut rate for the player's group, interpolated between rounds so a tenth of a point never causes a jump. */
export function debutRate(p: Pick<Prospect, 'level' | 'kind'>, fv: number): number {
  const rate = (round: number) => {
    const [reached, signed] = DEBUT_COUNTS[demographic(p)][Math.min(5, round) - 1];
    return reached / signed;
  };
  const r = talentRound(fv), lower = Math.floor(r);
  return rate(lower) + (rate(lower + 1) - rate(lower)) * (r - lower);
}

/** Shrinks value above org level (FV 35) toward it as the debut odds fall below those of a first-round college bat. */
export function riskAdjust(p: Pick<Prospect, 'level' | 'kind'>, fv: number): number {
  return fv <= 35 ? fv : 35 + (fv - 35) * (debutRate(p, fv) / BEST_DEBUT_RATE) ** 0.6;
}

/** 20-80, where 50 is a normal workload and no history. Null when nothing medical is known. */
export function durabilityScore(p: Prospect): number | null {
  const m = p.medical;
  if (!m) return null;
  let s = 56;
  s -= Math.max(0, m.effort - 3) * 4; // delivery effort, 1 easy to 8 violent
  if ((m.veloDelta ?? 0) > 2) s -= (m.veloDelta! - 2) * 4; // a sudden velocity jump raises arm risk
  s -= Math.min(12, (m.pitchCounts ?? []).filter((c) => c > 105).length * 4);
  for (const i of m.injuries) s -= i.severity * 5;
  if (p.kind === 'pitcher' && p.heightIn && p.weightLbs) s += clamp((p.weightLbs - (p.heightIn - 74) * 6 - 200) / 5, -4, 5);
  return clamp(s, 20, 80);
}

/** One SD of the FV projection, in points. Prep arms are widest and college bats narrowest; missing data widens it. */
export function projectionSD(p: Prospect, coverage: number, durability: number | null): number {
  let sd = isPrep(p) ? (p.kind === 'pitcher' ? 8.3 : 7.4) : p.level === 'JUCO' ? 6.8 : p.kind === 'pitcher' ? 5.7 : 5;
  sd += (1 - coverage) * 3.5;
  if (p.level === 'NCAA_D2' || p.level === 'NCAA_D3') sd += 1.2; // little evidence against pro-calibre pitching
  if (p.classYear !== 'JR' && p.classYear !== 'SR') sd += 0.8; // still two or more springs from the draft
  if (durability != null && durability < 45) sd += (45 - durability) * 0.08;
  return sd;
}

export const varianceLabel = (sd: number) => (sd >= 7.2 ? 'High variance' : sd >= 6 ? 'Medium variance' : 'Low variance, high floor');
export const riskLevel = (sd: number): RiskLevel => (sd < 5.6 ? 'Low' : sd < 7.2 ? 'Moderate' : sd < 9 ? 'High' : 'Extreme');

export function eta(p: Prospect, fv: number): number {
  let years = isPrep(p) ? (p.kind === 'pitcher' ? 4.6 : 4.3) : p.level === 'JUCO' ? 3.6 : p.kind === 'pitcher' ? 2.4 : 2.6;
  if (p.position === 'RP') years -= 0.6;
  if (p.position === 'C') years += 0.4;
  years -= clamp((fv - 50) / 10, -1, 1) * 0.7;
  return p.draftYear + Math.round(years);
}

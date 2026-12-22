/**
 * HS-to-NCAA translation engine.
 *
 * Puts a stat line from any level on one scale: D1-Equivalent (D1E), where 50 is an average regular in a
 * Power 4 conference and 10 points is one standard deviation.
 *
 * For each stat x earned at tier t:
 *
 *   z_tier  = (x - mean_t) / sd_t                    how good against peers at that level
 *   r       = n / (n + n0)                           shrink small samples toward average
 *   shift   = (1 - M_comp) * gapScaleSD              how far the level sits below Power 4, in SDs
 *   z_stat  = z_tier * r * spread_t - shift
 *   z       = w_t * z_stat + (1 - w_t) * z_tracking  blend with opponent-independent tracking data
 *   D1E stat = mean_P4 + z * sd_P4
 *
 * M_comp is the tier multiplier plus a conference or state adjustment. w_t falls from 0.60 in the SEC to
 * 0.15 in high school, so a prep hitter is judged mostly on exit velocity and contact quality, not on a .550
 * average. data_pipeline/processors/normalizer.py is the Python twin of this file.
 */
import type { Baseline, Baselines } from '../data/baselines.ts';
import defaults from '../data/modelConfig.json' with { type: 'json' };
import type { Kind, Prospect, StatLine, TierKey } from '../types.ts';

export interface TierConfig {
  tier: number; label: string; multiplier: number; spread: number; statWeight: number; n0Pa: number; n0Ip: number;
}
interface StatConfig { sign: number; weight: number; anchor: string; min: number; max: number }
export interface TranslationConfig {
  gapScaleSD: number;
  agePointsPerYear: number;
  ageCapPoints: number;
  performanceWeight: number;
  tiers: Record<TierKey, TierConfig>;
  conferences: Record<string, { tier: TierKey; adj: number }>;
  schoolTierOverrides: Record<string, TierKey>;
  stateAdjustments: Record<string, number>;
  referenceAges: Record<'HS' | 'JUCO' | 'COLLEGE', Record<string, number>>;
  stats: Record<Kind, Record<string, StatConfig>>;
  anchors: Record<Kind, Record<string, Record<string, number>>>;
}

export const DEFAULT_TRANSLATION = defaults as unknown as TranslationConfig;

export interface TranslatedLine {
  line: StatLine;
  tier: TierKey;
  multiplier: number;
  shiftSD: number;
  reliability: number;
  statWeight: number;
  rawScore: number;
  d1eScore: number;
  stats: Record<string, { raw: number; translated: number }>;
}
export interface Translation {
  /** The line as if every number had been posted in a Power 4 conference. */
  rawScore: number | null;
  d1eScore: number | null;
  lines: TranslatedLine[];
  ageDelta: number;
  agePoints: number;
}

export const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

export function zScore(x: number, b: Baseline, sign = 1): number {
  return b.sd ? clamp((sign * (x - b.mean)) / b.sd, -3.5, 3.5) : 0;
}

/** 50 is average and each 10 points is one SD. */
export const to2080 = (z: number) => clamp(50 + 10 * z, 20, 80);

export function tierKeyFor(line: StatLine, cfg: TranslationConfig): TierKey {
  switch (line.level) {
    case 'NCAA_D1':
      return cfg.schoolTierOverrides[line.school ?? ''] ?? cfg.conferences[line.conference ?? '']?.tier ?? 'MID';
    case 'NCAA_D2': return 'D2';
    case 'NCAA_D3': return 'D3';
    case 'JUCO': return line.elite ? 'JUCO_ELITE' : 'JUCO';
    case 'CAPE_COD': return 'CAPE';
    case 'SHOWCASE': return 'SHOWCASE';
    case 'HS_PREP': return 'HS';
  }
}

/** M_comp: tier multiplier plus the conference or state adjustment. */
export function competitionMultiplier(line: StatLine, cfg: TranslationConfig): number {
  let m = cfg.tiers[tierKeyFor(line, cfg)].multiplier;
  if (line.level === 'NCAA_D1') m += cfg.conferences[line.conference ?? '']?.adj ?? 0;
  if (line.level === 'HS_PREP') m += cfg.stateAdjustments[line.state ?? ''] ?? 0;
  return clamp(m, 0.3, 1.15);
}

/** Tracking composites as z-scores against D1 regulars. There is no level discount: a radar gun does not care who is pitching. */
export function trackingAnchors(kind: Kind, tracking: Record<string, number>, base: Baselines, cfg: TranslationConfig): Record<string, number | null> {
  const out: Record<string, number | null> = {};
  for (const [name, weights] of Object.entries(cfg.anchors[kind])) {
    let sum = 0, total = 0;
    for (const [metric, w] of Object.entries(weights)) {
      const x = tracking[metric];
      if (x == null) continue;
      const lowerIsBetter = kind === 'hitter' && (metric === 'whiffPct' || metric === 'chasePct');
      sum += w * zScore(x, base.d1Tracking[kind][metric], lowerIsBetter ? -1 : 1);
      total += w;
    }
    out[name] = total ? sum / total : null;
  }
  return out;
}

export function translateLine(line: StatLine, kind: Kind, tracking: Record<string, number>, base: Baselines, cfg: TranslationConfig): TranslatedLine | null {
  const key = tierKeyFor(line, cfg);
  const tier = cfg.tiers[key];
  const multiplier = competitionMultiplier(line, cfg);
  const shiftSD = (1 - multiplier) * cfg.gapScaleSD;
  const n0 = kind === 'hitter' ? tier.n0Pa : tier.n0Ip;
  const reliability = line.n ? line.n / (line.n + n0) : 0;
  const anchors = trackingAnchors(kind, tracking, base, cfg);
  const stats: TranslatedLine['stats'] = {};
  let raw = 0, d1e = 0, total = 0;
  for (const [name, s] of Object.entries(cfg.stats[kind])) {
    const x = line.stats[name];
    if (x == null) continue;
    const ref = base.tiers.P4[kind][name];
    const zStat = zScore(x, base.tiers[key][kind][name], s.sign) * reliability * tier.spread - shiftSD;
    const anchor = anchors[s.anchor];
    const w = anchor == null ? 1 : tier.statWeight;
    const z = w * zStat + (1 - w) * (anchor ?? 0);
    stats[name] = { raw: x, translated: clamp(ref.mean + s.sign * z * ref.sd, s.min, s.max) };
    raw += s.weight * zScore(x, ref, s.sign);
    d1e += s.weight * z;
    total += s.weight;
  }
  if (!total) return null;
  return { line, tier: key, multiplier, shiftSD, reliability, statWeight: tier.statWeight, rawScore: to2080(raw / total), d1eScore: to2080(d1e / total), stats };
}

/** A_adj: points for being young (or old) for the class. Drives projection, not the present grade. */
export function ageAdjustment(p: Pick<Prospect, 'age' | 'level' | 'classYear' | 'ageEstimated'>, cfg: TranslationConfig) {
  const group = p.level === 'HS_PREP' || p.level === 'SHOWCASE' ? 'HS' : p.level === 'JUCO' ? 'JUCO' : 'COLLEGE';
  const delta = p.ageEstimated ? 0 : cfg.referenceAges[group][p.classYear] - p.age;
  return { delta, points: clamp(delta * cfg.agePointsPerYear, -cfg.ageCapPoints, cfg.ageCapPoints) };
}

/** Combine every line, weighted by sample size and by the level it was earned at. */
export function translateProspect(p: Prospect, base: Baselines, cfg: TranslationConfig): Translation {
  const lines = p.lines.map((l) => translateLine(l, p.kind, p.tracking, base, cfg)).filter((t) => t !== null);
  const total = lines.reduce((s, t) => s + t.line.n * t.multiplier, 0);
  const mean = (k: 'rawScore' | 'd1eScore') => (total ? lines.reduce((s, t) => s + t[k] * t.line.n * t.multiplier, 0) / total : null);
  const age = ageAdjustment(p, cfg);
  return { rawScore: mean('rawScore'), d1eScore: mean('d1eScore'), lines, ageDelta: age.delta, agePoints: age.points };
}

/**
 * D1E to the professional 20-80 scale (the MLE step). An average Power 4 regular projects as an
 * organizational player, so D1E 50 maps to 35, and every D1E point above that is worth 0.8.
 */
export const d1eToPro = (d1e: number) => clamp(35 + (d1e - 50) * 0.8, 20, 80);

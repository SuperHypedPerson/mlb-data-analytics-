import type { Kind, TierKey } from '../types.ts';
import shipped from './baselines.json' with { type: 'json' };

export interface Baseline { mean: number; sd: number; n?: number }
export interface Baselines {
  tiers: Record<TierKey, Record<Kind, Record<string, Baseline>>>;
  d1Tracking: Record<Kind, Record<string, Baseline>>;
  mlbTracking: Record<Kind, Record<string, Baseline>>;
}

/** Shipped baselines, overlaid with whatever the pipeline has measured. */
export function mergeBaselines(base: Baselines, measured?: Partial<Pick<Baselines, 'tiers' | 'mlbTracking'>>): Baselines {
  const out = structuredClone(base);
  for (const [tier, kinds] of Object.entries(measured?.tiers ?? {}))
    for (const [kind, stats] of Object.entries(kinds)) Object.assign(out.tiers[tier as TierKey][kind as Kind], stats);
  for (const [kind, metrics] of Object.entries(measured?.mlbTracking ?? {})) Object.assign(out.mlbTracking[kind as Kind], metrics);
  return out;
}

export const SHIPPED_BASELINES = shipped as unknown as Baselines;

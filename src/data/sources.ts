/** Demo data plus whatever the pipeline has written to src/data/generated/. Every generated file is optional. */
import type { Prospect, Source } from '../types.ts';
import { mergeBaselines, SHIPPED_BASELINES, type Baselines } from './baselines.ts';
import demo from './prospects.json' with { type: 'json' };
import { buildTeams } from './teams.ts';

const files = import.meta.glob(['./generated/*.json', '!./generated/draft_history.json'], { eager: true, import: 'default' });
const generated = <T,>(name: string, fallback: T) => (files[`./generated/${name}.json`] as T | undefined) ?? fallback;

export interface StepStatus { status: 'ok' | 'stale' | 'skipped'; at?: string; triedAt?: string; source?: string; rows?: number; exported?: number; reason?: string }
export interface MetricVector { id: number; name: string; kind: 'hitter' | 'pitcher'; metrics: Record<string, number> }

export const PROSPECTS: Record<Source, Prospect[]> = {
  demo: demo as unknown as Prospect[],
  ncaa: generated<Prospect[]>('ncaa_prospects', []),
  amateur: generated<Prospect[]>('amateur_prospects', []),
};
export const SOURCE_LABEL: Record<Source, string> = { demo: 'Demo board', ncaa: 'Real NCAA D1', amateur: 'My imports' };
export const BASELINES: Baselines = mergeBaselines(SHIPPED_BASELINES, generated('baselines', undefined));
export const TEAMS = buildTeams(generated('mlb_teams', []));
export const PIPELINE_STEPS = generated<{ steps: Record<string, StepStatus> }>('manifest', { steps: {} }).steps;
export const MLB_VECTORS = generated<MetricVector[]>('mlb_metric_vectors', []);

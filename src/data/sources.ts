/** Demo data plus whatever the pipeline has written to src/data/generated/. Every generated file is optional. */
import type { Prospect, Source, Verdict } from '../types.ts';
import { mergeBaselines, SHIPPED_BASELINES, type Baselines } from './baselines.ts';
import demo from './prospects.json' with { type: 'json' };
import { buildTeams } from './teams.ts';

const files = import.meta.glob(['./generated/*.json', '!./generated/draft_history.json'], { eager: true, import: 'default' });
const generated = <T,>(name: string, fallback: T) => (files[`./generated/${name}.json`] as T | undefined) ?? fallback;

export interface StepStatus { status: 'ok' | 'stale' | 'skipped'; at?: string; triedAt?: string; source?: string; rows?: number; exported?: number; reason?: string }
export interface MetricVector { id: number; name: string; kind: 'hitter' | 'pitcher'; metrics: Record<string, number> }

export interface DraftTest {
  draft: number; trainedOn: number[]; players: number; drafted: number; allPicks: number; highSchoolPicks: number; boardCaught: number; boardSize: number;
  verdicts: Verdicts;
  top: { n: number; drafted: number }[];
  calibration: { from: number; to: number; n: number; said: number; happened: number }[];
}
type Verdicts = Record<Verdict, { n: number; drafted: number }>;
export type HighSchoolModel = { drafts: number[]; onBoard: number } & (
  | { basis: 'event'; n: number; drafted: number; rate: number | null }
  | {
    basis: 'rank'; ranking: string; noPosition: number;
    bands: { from: number; to: number; n: number; drafted: number }[];
    unranked: { n: number; drafted: number };
    tests: { draft: number; expected: number; drafted: number; verdicts: Verdicts }[];
    sources: { label: string; url: string; date: string; players: number }[];
  });
export interface DraftModel {
  draft: number; season: number; learnedFrom: number[]; eligible: number; onBoard: number;
  cutoffs: { likely: number; bubble: number; board: number };
  tests: DraftTest[];
  highSchool: HighSchoolModel;
  lookback: { name: string; school: string; position: string; chance: number; round: string | null }[];
}
export const DRAFT_MODEL = generated<DraftModel | null>('draft_model', null);

export const PROSPECTS: Record<Source, Prospect[]> = {
  demo: demo as unknown as Prospect[],
  prospects: [...generated<Prospect[]>('draft_prospects', []), ...generated<Prospect[]>('draft_prospects_hs', [])],
  amateur: generated<Prospect[]>('amateur_prospects', []),
};
export const SOURCE_LABEL: Record<Source, string> = { demo: 'Demo board', prospects: `${DRAFT_MODEL?.draft ?? 'Draft'} prospects`, amateur: 'My imports' };
export const BASELINES: Baselines = mergeBaselines(SHIPPED_BASELINES, generated('baselines', undefined));
export const TEAMS = buildTeams(generated('mlb_teams', []));
export const PIPELINE_STEPS = generated<{ steps: Record<string, StepStatus> }>('manifest', { steps: {} }).steps;
export const MLB_VECTORS = generated<MetricVector[]>('mlb_metric_vectors', []);

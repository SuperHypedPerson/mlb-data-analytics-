import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { BASELINES, PROSPECTS } from '../data/sources.ts';
import { DEFAULT_WEIGHTS, evaluate, type Evaluation, type PositionWeights } from '../models/archetypeEngine.ts';
import { riskAdjust } from '../models/riskEngine.ts';
import { DEFAULT_TRANSLATION, type TranslationConfig } from '../models/translationEngine.ts';
import type { Prospect, Source, TierKey } from '../types.ts';

export type View = 'board' | 'odds' | 'lab' | 'warroom' | 'compare';
export type Lens = 'analytics' | 'scout' | 'crosschecker' | 'mine' | 'consensus';
export const LENS_LABEL: Record<Lens, string> = {
  analytics: 'Analytics model', scout: 'Eye-test scout', crosschecker: 'Area crosschecker', mine: 'My grades', consensus: 'Consensus average',
};
export const DISSENT_POINTS = 10;

/** Only what differs from modelConfig.json is stored, so new defaults reach people who never touched a slider. */
export interface TranslationSettings {
  multipliers: Partial<Record<TierKey, number>>;
  statWeights: Partial<Record<TierKey, number>>;
  gapScaleSD?: number; agePointsPerYear?: number; performanceWeight?: number;
  /** 0 ignores regional strength, 1 is the default and 2 doubles it. */
  regionScale?: number;
}
export interface Persisted {
  theme: 'light' | 'dark';
  source: Source;
  lens: Lens;
  riskAdjusted: boolean;
  weights: PositionWeights;
  presets: { id: string; label: string; weights: PositionWeights }[];
  translation: TranslationSettings;
  compare: string[];
  myGrades: Record<string, number>;
  notes: Record<string, string>;
  /** Team -> overall pick -> prospect id. */
  draft: Record<string, Record<number, string>>;
}

const KEY = 'diamondos:v1';
const DEFAULTS: Persisted = {
  theme: 'light', source: PROSPECTS.prospects.length ? 'prospects' : 'demo', lens: 'analytics', riskAdjusted: false, weights: DEFAULT_WEIGHTS, presets: [],
  translation: { multipliers: {}, statWeights: {} }, compare: [], myGrades: {}, notes: {}, draft: {},
};

function load(): Persisted {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Persisted>;
    const s = { ...DEFAULTS, ...saved };
    if (!PROSPECTS[s.source]?.length) s.source = DEFAULTS.source; // that pool is empty or no longer exists
    return s;
  } catch {
    return DEFAULTS; // private browsing or a corrupt save
  }
}

export function applySettings(t: TranslationSettings): TranslationConfig {
  const cfg = structuredClone(DEFAULT_TRANSLATION);
  for (const [k, v] of Object.entries(t.multipliers)) cfg.tiers[k as TierKey].multiplier = v;
  for (const [k, v] of Object.entries(t.statWeights)) cfg.tiers[k as TierKey].statWeight = v;
  cfg.gapScaleSD = t.gapScaleSD ?? cfg.gapScaleSD;
  cfg.agePointsPerYear = t.agePointsPerYear ?? cfg.agePointsPerYear;
  cfg.performanceWeight = t.performanceWeight ?? cfg.performanceWeight;
  if (t.regionScale != null) for (const s of Object.keys(cfg.stateAdjustments)) cfg.stateAdjustments[s] *= t.regionScale;
  return cfg;
}

export interface BoardRow {
  p: Prospect;
  ev: Evaluation;
  /** False when there are no stats, tools or scout grades, so FV would mean nothing. */
  graded: boolean;
  /** Score under the chosen lens, risk-adjusted when that is on. Null if that evaluator has no grade. */
  score: number | null;
  rank: number;
  views: Partial<Record<Exclude<Lens, 'consensus'>, number>>;
  spread: number;
  dissent: boolean;
}

interface Store extends Persisted {
  view: View;
  openId: string | null;
  helpTopic: string | null;
  cfg: TranslationConfig;
  rows: BoardRow[];
  byId: Map<string, BoardRow>;
  set: (patch: Partial<Persisted> | ((s: Persisted) => Partial<Persisted>)) => void;
  go: (view: View) => void;
  open: (id: string | null) => void;
  help: (topic: string | null) => void;
  toggleCompare: (id: string) => void;
}

const Ctx = createContext<Store | null>(null);
export function useStore(): Store {
  const s = use(Ctx);
  if (!s) throw new Error('useStore needs StoreProvider');
  return s;
}

export function buildRows(prospects: Prospect[], cfg: TranslationConfig, s: Pick<Persisted, 'weights' | 'lens' | 'riskAdjusted' | 'myGrades'>): BoardRow[] {
  const rows = prospects.map((p): BoardRow => {
    const ev = evaluate(p, BASELINES, cfg, s.weights);
    const graded = p.lines.length > 0 || Object.keys(p.tracking).length > 0 || !!p.scoutGrades;
    const views: BoardRow['views'] = { ...(graded && { analytics: ev.fv }), ...p.perspectives };
    if (s.myGrades[p.id] != null) views.mine = s.myGrades[p.id];
    const all = Object.values(views);
    const spread = all.length ? Math.max(...all) - Math.min(...all) : 0;
    const grade = s.lens === 'consensus' && all.length ? all.reduce((a, b) => a + b, 0) / all.length : s.lens === 'consensus' ? null : (views[s.lens] ?? null);
    const score = grade != null && s.riskAdjusted ? riskAdjust(p, grade) : grade;
    return { p, ev, graded, score, rank: 0, views, spread, dissent: spread >= DISSENT_POINTS };
  });
  rows.sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.ev.fv - a.ev.fv);
  rows.forEach((r, i) => { r.rank = i + 1; });
  return rows;
}

const DEFAULT_VIEW: View = PROSPECTS.prospects.length ? 'odds' : 'board';
const VIEWS: View[] = ['board', 'odds', 'lab', 'warroom', 'compare'];
function readHash(): { view: View; openId: string | null } {
  const [view, id] = location.hash.slice(1).split('/');
  return { view: VIEWS.includes(view as View) ? (view as View) : DEFAULT_VIEW, openId: id || null };
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [saved, setSaved] = useState(load);
  const [route, setRoute] = useState(readHash);
  const [helpTopic, help] = useState<string | null>(null);

  const set = useCallback<Store['set']>((patch) => setSaved((s) => ({ ...s, ...(typeof patch === 'function' ? patch(s) : patch) })), []);

  useEffect(() => {
    try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* storage full or blocked: keep working in memory */ }
  }, [saved]);
  useEffect(() => { document.documentElement.classList.toggle('dark', saved.theme === 'dark'); }, [saved.theme]);
  useEffect(() => {
    const onHash = () => setRoute(readHash());
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);

  const navigate = useCallback((next: { view: View; openId: string | null }) => {
    history.pushState(null, '', `#${next.view}${next.openId ? `/${next.openId}` : ''}`);
    setRoute(next);
  }, []);
  useEffect(() => {
    const onPop = () => setRoute(readHash());
    addEventListener('popstate', onPop);
    return () => removeEventListener('popstate', onPop);
  }, []);

  const cfg = useMemo(() => applySettings(saved.translation), [saved.translation]);
  const { source, weights, lens, riskAdjusted, myGrades } = saved;
  const rows = useMemo(() => buildRows(PROSPECTS[source], cfg, { weights, lens, riskAdjusted, myGrades }), [source, cfg, weights, lens, riskAdjusted, myGrades]);
  const byId = useMemo(() => new Map(rows.map((r) => [r.p.id, r])), [rows]);

  const store: Store = {
    ...saved, ...route, helpTopic, cfg, rows, byId, set, help,
    go: (view) => { navigate({ view, openId: null }); scrollTo(0, 0); },
    open: (openId) => navigate({ view: route.view, openId }),
    toggleCompare: (id) => set((s) => {
      const valid = s.compare.filter((x) => byId.has(x));
      return { compare: valid.includes(id) ? valid.filter((x) => x !== id) : valid.length < 4 ? [...valid, id] : valid };
    }),
  };
  return <Ctx value={store}>{children}</Ctx>;
}

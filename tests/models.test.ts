import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SHIPPED_BASELINES as base, mergeBaselines } from '../src/data/baselines.ts';
import { BASELINES, DRAFT_MODEL, PROSPECTS, TEAMS } from '../src/data/sources.ts';
import { DRAFT_ORDER, NEED_GROUPS, picksFor, slotValue } from '../src/data/teams.ts';
import { ARCHETYPES, archetypeFit, COMPONENTS, componentsFor, DEFAULT_WEIGHTS, evaluate, gradeAll, POSITIONS, WEIGHT_PRESETS } from '../src/models/archetypeEngine.ts';
import { comparePlayers, cosine } from '../src/models/compsEngine.ts';
import { debutRate, durabilityScore, riskAdjust, talentRound } from '../src/models/riskEngine.ts';
import { ageAdjustment, competitionMultiplier, DEFAULT_TRANSLATION as cfg, translateLine, translateProspect } from '../src/models/translationEngine.ts';
import { askingPrice, findPairings, isAvailable, isToughSign, mockFirstRound, optimizePool, poolFor, signability, summarizePool, type Candidate } from '../src/models/warRoom.ts';
import { applySettings, buildRows } from '../src/state/store.tsx';
import type { Prospect, StatLine } from '../src/types.ts';

const demo = PROSPECTS.demo;
const COLLEGE = PROSPECTS.prospects.filter((p) => p.level === 'NCAA_D1');
const ev = (p: Prospect, c = cfg, w = DEFAULT_WEIGHTS) => evaluate(p, BASELINES, c, w);
const byName = (n: string) => demo.find((p) => p.name === n)!;
const board: Candidate[] = demo.filter((p) => p.draftYear === 2027).map((p) => ({ p, ev: ev(p) })).sort((a, b) => b.ev.fv - a.ev.fv).map((c, i) => ({ ...c, rank: i + 1 }));

const bat = (level: StatLine['level'], extra: Partial<StatLine> = {}): StatLine => ({ level, label: 't', n: 200, stats: { avg: 0.4, obp: 0.5, slg: 0.7, iso: 0.3, kPct: 10, bbPct: 15 }, ...extra });
const score = (l: StatLine, tracking = {}) => translateLine(l, 'hitter', tracking, base, cfg)!.d1eScore;

describe('translation engine', () => {
  it('discounts the same line more at lower levels', () => {
    const order = [bat('NCAA_D1', { conference: 'SEC' }), bat('NCAA_D1', { conference: 'WCC' }), bat('JUCO', { elite: true }), bat('HS_PREP', { state: 'TX' }), bat('HS_PREP', { state: 'MN' })].map((l) => score(l));
    for (let i = 1; i < order.length; i++) expect(order[i]).toBeLessThan(order[i - 1]);
  });
  it('turns a .550 high school average into an ordinary college one', () => {
    const t = translateLine(bat('HS_PREP', { state: 'OH', stats: { avg: 0.55 } }), 'hitter', {}, base, cfg)!;
    expect(t.stats.avg.translated).toBeLessThan(0.3);
    expect(t.rawScore).toBe(80);
  });
  it('leans on tracking for high school players and on stats for Power 4 players', () => {
    const loud = { ev90: 108, maxEv: 114, batSpeed: 76 }, soft = { ev90: 98, maxEv: 104, batSpeed: 65 };
    const swing = (l: StatLine) => score(l, loud) - score(l, soft);
    expect(swing(bat('HS_PREP'))).toBeGreaterThan(1.5 * swing(bat('NCAA_D1', { conference: 'SEC' })));
  });
  it('rewards youth in the order the spec asks for', () => {
    const pts = (age: number, level: Prospect['level'], classYear: Prospect['classYear']) => ageAdjustment({ age, level, classYear }, cfg).points;
    const young = pts(17.5, 'HS_PREP', 'SR');
    expect(young).toBeGreaterThan(pts(19.2, 'HS_PREP', 'SR'));
    expect(young).toBeGreaterThan(pts(22.5, 'NCAA_D1', 'SR'));
    const p = byName('Jaxon Deveraux-Hill');
    expect(ev({ ...p, age: 17.5 }).upside).toBeGreaterThan(ev({ ...p, age: 19.2 }).upside);
  });
  it('shrinks small samples toward average for the level', () => {
    const sec = { conference: 'SEC' };
    expect(score(bat('NCAA_D1', { ...sec, n: 20 }))).toBeLessThan(score(bat('NCAA_D1', { ...sec, n: 250 })));
  });
  it('handles missing stats and stays finite for every player we ship', () => {
    expect(translateLine(bat('JUCO', { stats: {} }), 'hitter', {}, base, cfg)).toBeNull();
    for (const p of [...demo, ...PROSPECTS.prospects]) {
      const e = ev(p);
      for (const x of [e.fv, e.present, e.low, e.high, e.sd, e.riskAdjustedFv]) expect(Number.isFinite(x), p.name).toBe(true);
      expect(e.present).toBeLessThanOrEqual(e.fv);
    }
  });
  it('measured baselines replace shipped ones without dropping the rest', () => {
    const m = mergeBaselines(base, { mlbTracking: { hitter: { ev90: { mean: 1, sd: 1 } } } } as never);
    expect(m.mlbTracking.hitter.ev90.mean).toBe(1);
    expect(m.mlbTracking.hitter.sixty).toEqual(base.mlbTracking.hitter.sixty);
  });
  it('matches the Python pipeline', () => {
    const path = new URL('./fixtures/translation_parity.json', import.meta.url);
    const cases = [...demo.filter((_, i) => i % 6 === 0), ...COLLEGE.slice(0, 4)].map((p) => {
      const t = translateProspect(p, base, cfg);
      return { prospect: { id: p.id, kind: p.kind, lines: p.lines, tracking: p.tracking }, rawScore: t.rawScore, d1eScore: t.d1eScore };
    });
    if (process.env.UPDATE_FIXTURES) writeFileSync(path, JSON.stringify(cases, null, 1) + '\n');
    for (const c of JSON.parse(readFileSync(path, 'utf8'))) {
      const t = translateProspect(c.prospect, base, cfg);
      expect(t.d1eScore).toBeCloseTo(c.d1eScore, 6);
      expect(t.rawScore).toBeCloseTo(c.rawScore, 6);
    }
  });
});

describe('grades, weights and archetypes', () => {
  it('has a weight for every tool and every archetype uses known tools', () => {
    for (const p of POSITIONS) for (const c of componentsFor(p)) expect(COMPONENTS[c]).toBeDefined();
    for (const a of ARCHETYPES) for (const c of Object.keys(a.weights)) expect(COMPONENTS[c as keyof typeof COMPONENTS]).toBeDefined();
  });
  it('re-ranks when weights change', () => {
    const s = { lens: 'analytics' as const, riskAdjusted: false, myGrades: {} };
    const ids = (w: typeof DEFAULT_WEIGHTS) => buildRows(demo, cfg, { ...s, weights: w }).map((r) => r.p.id).join();
    const lists = WEIGHT_PRESETS.map((p) => ids(p.weights));
    expect(new Set(lists).size).toBe(WEIGHT_PRESETS.length);
  });
  it('every translation setting moves at least one score', () => {
    const none = { multipliers: {}, statWeights: {} };
    const sum = (t: Parameters<typeof applySettings>[0]) => demo.reduce((x, p) => x + ev(p, applySettings(t)).fv, 0);
    const start = sum(none);
    for (const k of Object.keys(cfg.tiers)) expect(sum({ ...none, multipliers: { [k]: 0.5 } }), k).not.toBeCloseTo(start, 4);
    for (const k of ['P4', 'MID', 'SHOWCASE', 'HS']) expect(sum({ ...none, statWeights: { [k]: 1 } }), k).not.toBeCloseTo(start, 4);
    for (const t of [{ gapScaleSD: 9 }, { agePointsPerYear: 8 }, { performanceWeight: 0.7 }, { regionScale: 3 }]) expect(sum({ ...none, ...t }), JSON.stringify(t)).not.toBeCloseTo(start, 4);
  });
  it('gives prototypes the archetype they were built for', () => {
    for (const [name, id] of [['Holden Vassarette', 'tto-slugger'], ['Maddox Fairweather', 'pitch-lab'], ['Emmett Rasmusk', 'crafty-lefty'], ['Reuben Castellaneta', 'high-leverage'], ['Wyatt Dunmorrow', 'defensive-c'], ['Nico Valdespino', 'table-setter'], ['Cade Merrowin', 'five-tool-ss'], ['Jonah Kestervane', 'frontline-sp']])
      expect(ev(byName(name)).fits[0].archetype.id, name).toBe(id);
  });
  it('does not guess a fit without tool data', () => {
    const p = COLLEGE[0];
    expect(ARCHETYPES.every((a) => archetypeFit(p, gradeAll(p, BASELINES), a) === null)).toBe(true);
  });
});

describe('risk', () => {
  it('uses the published debut rates and stays continuous', () => {
    expect(debutRate({ level: 'NCAA_D1', kind: 'hitter' }, 60)).toBeCloseTo(122 / 156);
    expect(talentRound(48)).toBe(2);
    for (let fv = 36; fv < 60; fv += 0.1) expect(Math.abs(riskAdjust({ level: 'HS_PREP', kind: 'hitter' }, fv + 0.1) - riskAdjust({ level: 'HS_PREP', kind: 'hitter' }, fv))).toBeLessThan(0.6);
  });
  it('gives prep arms a wider range than college bats', () => {
    expect(ev(byName('Lincoln Aldermoor')).sd).toBeGreaterThan(ev(byName('Cade Merrowin')).sd + 2);
  });
  it('marks down effort, velocity spikes, workload and injuries', () => {
    const p = byName('Jonah Kestervane'), clean = durabilityScore(p)!;
    for (const m of [{ effort: 7 }, { veloDelta: 4 }, { pitchCounts: [110, 112, 115] }, { injuries: [{ year: 2025, what: 'x', severity: 3 as const }] }])
      expect(durabilityScore({ ...p, medical: { ...p.medical!, ...m } })).toBeLessThan(clean);
  });
});

describe('comps', () => {
  it('cosine is 1 for the same shape and -1 for the opposite', () => {
    expect(cosine([1, 2], [2, 4])).toBeCloseTo(1);
    expect(cosine([1, 2], [-1, -2])).toBeCloseTo(-1);
  });
  it('orders outcomes and names three different players', () => {
    for (const p of demo) {
      const c = comparePlayers(p, ev(p))!;
      expect(c.outcomes[0].grade).toBeGreaterThan(c.outcomes[1].grade);
      expect(c.outcomes[1].grade).toBeGreaterThan(c.outcomes[2].grade);
      expect(new Set(c.outcomes.map((o) => o.comp.name)).size).toBe(3);
    }
  });
});

describe('war room', () => {
  it('has 30 clubs, 300 picks and published slot values', () => {
    expect(TEAMS).toHaveLength(30);
    expect(DRAFT_ORDER).toHaveLength(300);
    expect(slotValue(1)).toBe(11350600);
    for (const t of TEAMS) for (const g of NEED_GROUPS) expect(t.needs[g]).toBeGreaterThanOrEqual(0);
  });
  it('never breaks the pool limit, never repeats a player and respects availability', () => {
    for (const t of TEAMS) for (const useOverage of [true, false]) {
      const picks = picksFor(t.abbr), pool = poolFor(picks);
      const plan = optimizePool(t, picks, board, { riskAdjusted: true, useOverage });
      expect(plan.reduce((s, a) => s + a.bonus, 0)).toBeLessThanOrEqual(pool * (useOverage ? 1.05 : 1));
      const ids = plan.flatMap((a) => a.candidate?.p.id ?? []);
      expect(new Set(ids).size).toBe(ids.length);
      for (const a of plan) if (a.candidate) expect(isAvailable(a.candidate, a.pick.overall)).toBe(true);
    }
  });
  it('keeps locked players and still returns a plan when a lock costs too much', () => {
    const t = TEAMS.find((x) => x.abbr === 'LAD')!, picks = picksFor('LAD'), top = board.find((c) => c.p.name === 'Cade Merrowin')!;
    const plan = optimizePool(t, picks, board, { riskAdjusted: false, useOverage: true, locked: { 28: top.p.id } });
    expect(plan[0].candidate?.p.id).toBe(top.p.id);
    expect(plan).toHaveLength(10);
    expect(summarizePool(poolFor(picks), plan.map((a) => a.bonus)).status).toBe('penalty');
  });
  it('taxes the first 5% and penalizes past it', () => {
    expect(summarizePool(100, [90]).status).toBe('ok');
    expect(summarizePool(100, [104])).toMatchObject({ status: 'taxed', overage: 4, tax: 3 });
    expect(summarizePool(100, [106]).status).toBe('penalty');
  });
  it('pairs a cheap senior with an overslot prep player', () => {
    const picks = picksFor('CLE');
    const senior = board.find((c) => c.p.name === 'Lorenzo Achterberg')!, prep = board.find((c) => c.p.name === 'Tyrese Vanterpool')!;
    const [pair] = findPairings([{ pick: picks[1], candidate: senior, bonus: askingPrice(senior) }, { pick: picks[2], candidate: prep, bonus: askingPrice(prep) }]);
    expect(pair.save.candidate).toBe(senior);
    expect(pair.spend.candidate).toBe(prep);
    expect(isToughSign(prep)).toBe(true);
    expect(signability(prep)).toBe('Overslot');
    expect(signability(senior)).toBe('Underslot');
  });
  it('mocks 30 different players', () => {
    const m = mockFirstRound(TEAMS, DRAFT_ORDER.slice(0, 30), board, false);
    expect(new Set(m.map((x) => x.candidate.p.id)).size).toBe(30);
  });
});

describe('demo data', () => {
  it('covers the classes and levels in the spec', () => {
    expect(demo.length).toBeGreaterThanOrEqual(45);
    expect(new Set(demo.map((p) => p.id)).size).toBe(demo.length);
    expect(new Set(demo.map((p) => p.draftYear))).toEqual(new Set([2027, 2028, 2029]));
    const levels = new Set(demo.flatMap((p) => p.lines.map((l) => l.level)));
    for (const l of ['NCAA_D1', 'JUCO', 'HS_PREP', 'CAPE_COD', 'SHOWCASE']) expect(levels).toContain(l);
    expect(buildRows(demo, cfg, { weights: DEFAULT_WEIGHTS, lens: 'analytics', riskAdjusted: false, myGrades: {} }).some((r) => r.dissent)).toBe(true);
    expect(competitionMultiplier({ level: 'HS_PREP', label: '', n: 1, stats: {}, state: 'TX' }, cfg)).toBeGreaterThan(0.62);
  });
});

describe('draft odds', () => {
  const m = DRAFT_MODEL!;
  it('gives every prospect a chance that matches the verdict and the board cut-off', () => {
    expect(COLLEGE.length).toBe(m.onBoard);
    for (const { name, draft: d } of PROSPECTS.prospects) {
      if (d!.basis === 'stats') expect(d!.chance, name).toBeGreaterThanOrEqual(m.cutoffs.board - 0.001);
      expect(d!.topTen ?? 0, name).toBeLessThanOrEqual(d!.chance);
      const edge = Math.min(Math.abs(d!.chance - m.cutoffs.likely), Math.abs(d!.chance - m.cutoffs.bubble));
      if (edge > 0.001) expect(d!.verdict, name).toBe(d!.chance >= m.cutoffs.likely ? 'likely' : d!.chance >= m.cutoffs.bubble ? 'bubble' : 'unlikely');
    }
  });
  it('is only ever tested on drafts it did not learn from', () => {
    for (const t of m.tests) {
      expect(t.trainedOn).not.toContain(t.draft);
      expect(t.verdicts.likely.n + t.verdicts.bubble.n + t.verdicts.unlikely.n).toBe(t.players);
      expect(t.verdicts.likely.drafted / t.verdicts.likely.n).toBeGreaterThan(t.verdicts.bubble.drafted / t.verdicts.bubble.n);
    }
  });
});

it('leaves a player with no stats or tools ungraded', () => {
  const p: Prospect = { ...COLLEGE[0], id: 'x', lines: [], tracking: {} };
  for (const lens of ['analytics', 'consensus', 'mine'] as const) {
    const [r] = buildRows([p], cfg, { weights: DEFAULT_WEIGHTS, lens, riskAdjusted: false, myGrades: {} });
    expect([r.graded, r.score, r.spread]).toEqual([false, null, 0]);
  }
});

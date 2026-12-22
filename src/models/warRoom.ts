/** Bonus pool math, team fit, the pool optimizer and the first-round mock. */
import { slotValue, type DraftPick, type Team } from '../data/teams.ts';
import type { Position, Prospect } from '../types.ts';
import type { Evaluation } from './archetypeEngine.ts';
import { isPrep } from './riskEngine.ts';

export interface Candidate { p: Prospect; ev: Evaluation; rank: number }
export type SignabilityFlag = 'Underslot' | 'Slot' | 'Overslot';

export const DRAFT_ROUNDS_IN_POOL = 10;
/** Clubs may exceed the pool by up to 5% and pay a 75% tax on the overage. Past 5% they lose future picks. */
export const POOL_OVERAGE = 0.05;
export const OVERAGE_TAX = 0.75;

const MIN_BONUS = 10_000;

export const industryPick = (c: Candidate) => c.p.industryRank ?? c.rank;

/** What it takes to sign the player: slot at the player's industry rank, times his leverage. */
export function askingPrice(c: Candidate): number {
  return Math.max(MIN_BONUS, Math.round((slotValue(industryPick(c)) * (c.p.askMultiplier ?? 1)) / 1000) * 1000);
}

/** Judged against a pick's slot when given one, otherwise against slot where the player is expected to go. */
export function signability(c: Candidate, slot = slotValue(industryPick(c))): SignabilityFlag {
  const r = askingPrice(c) / slot;
  return r > 1.08 ? 'Overslot' : r < 0.92 ? 'Underslot' : 'Slot';
}

export function leverage(p: Prospect): string {
  if (isPrep(p)) return p.commitment ? `Can turn down pro money for ${p.commitment}` : 'High school player with college options';
  if (p.level === 'JUCO') return p.commitment ? `Can transfer to ${p.commitment}` : 'Can transfer to a four-year school';
  if (p.classYear === 'SR') return 'Senior with no eligibility left, so little leverage';
  return 'Junior who can return to school';
}

/** Rough surplus value of an FV in $M. Doubles about every 4.5 points, which matches how steeply slot values fall. */
export const fvValue = (fv: number) => 20 * 2 ** ((fv - 55) / 4.5);

const NEED_GROUP: Record<Position, (keyof Team['needs'])[]> = {
  C: ['C'], '1B': ['1B'], '2B': ['2B', 'SS'], '3B': ['3B', '1B'], SS: ['SS', '2B', '3B'], CF: ['CF', 'COF'], COF: ['COF', '1B'], SP: ['SP'], RP: ['RP'], SWG: ['RP', 'SP'],
};

/** 0-100 need at the player's position. Moving down the defensive spectrum counts at 75%. */
export function needFor(team: Team, pos: Position): number {
  return Math.max(...NEED_GROUP[pos].map((g, i) => team.needs[g] * (i ? 0.75 : 1)));
}

/** Best player available first; need moves value by at most +/-15%, because draftees are years away. */
export function teamValue(team: Team, c: Candidate, riskAdjusted: boolean): number {
  const fv = riskAdjusted ? c.ev.riskAdjustedFv : c.ev.fv;
  return fvValue(fv) * (1 + ((needFor(team, c.p.position) - 50) / 50) * 0.15);
}

/** Prep players asking for 25% or more over slot slide past clubs that cannot pay, so they stay on the board longer. */
export const isToughSign = (c: Candidate) => isPrep(c.p) && (c.p.askMultiplier ?? 1) >= 1.25;

/** Still there at this pick? Most players go within about 12% of their industry rank; tough signs can slide to 1.8 times it. */
export function isAvailable(c: Candidate, pick: number): boolean {
  const rank = industryPick(c);
  return isToughSign(c) ? rank * 1.8 >= pick : rank >= pick - Math.max(2, pick * 0.12);
}

export interface Assignment { pick: DraftPick; candidate: Candidate | null; bonus: number }
export interface PoolSummary { pool: number; committed: number; remaining: number; overage: number; tax: number; status: 'ok' | 'taxed' | 'penalty' }

export function summarizePool(pool: number, bonuses: number[]): PoolSummary {
  const committed = bonuses.reduce((s, b) => s + b, 0);
  const overage = Math.max(0, committed - pool);
  return {
    pool, committed, remaining: pool - committed, overage,
    tax: overage * OVERAGE_TAX, status: overage === 0 ? 'ok' : overage <= pool * POOL_OVERAGE ? 'taxed' : 'penalty',
  };
}

export const poolFor = (picks: DraftPick[]) => picks.reduce((s, p) => s + p.slot, 0);

/** Picks with nobody on the board are assumed to go to college seniors who sign for this share of slot. */
export const FILLER_SHARE = { early: 0.9, late: 0.45 };
export const fillerBonus = (pick: DraftPick) => Math.round(pick.slot * (pick.round <= 5 ? FILLER_SHARE.early : FILLER_SHARE.late));

export interface OptimizerOptions { riskAdjusted: boolean; useOverage: boolean; locked?: Record<number, string>; beam?: number }

/**
 * Choose a player (or a filler) for every pick to get the most team value the pool can pay for.
 * Beam search: go pick by pick, keep the best few hundred partial drafts, and drop any that could not sign the
 * remaining picks even at filler prices. Partial drafts are ranked with a credit for unspent money so that
 * underslot savings survive long enough to be spent on an overslot player.
 */
export function optimizePool(team: Team, picks: DraftPick[], board: Candidate[], opt: OptimizerOptions): Assignment[] {
  const cap = poolFor(picks) * (opt.useOverage ? 1 + POOL_OVERAGE : 1);
  const fillersAfter = picks.map((_, i) => picks.slice(i + 1).reduce((s, p) => s + fillerBonus(p), 0));
  const locked = opt.locked ?? {};
  const lockedIds = new Set(Object.values(locked));
  const priced = board.map((c) => ({ c, bonus: askingPrice(c), value: teamValue(team, c, opt.riskAdjusted) }));
  interface State { value: number; spent: number; taken: string[]; out: Assignment[] }
  let states: State[] = [{ value: 0, spent: 0, taken: [], out: [] }];
  const totalValue = Math.max(...priced.map((x) => x.value), 1);
  picks.forEach((pick, i) => {
    const forced = locked[pick.overall];
    const options = priced.filter((x) => (forced ? x.c.p.id === forced : !lockedIds.has(x.c.p.id) && isAvailable(x.c, pick.overall)));
    const next: State[] = [];
    for (const s of states) {
      if (!forced || !options.length) {
        const bonus = fillerBonus(pick);
        next.push({ value: s.value + fvValue(36), spent: s.spent + bonus, taken: s.taken, out: [...s.out, { pick, candidate: null, bonus }] });
      }
      for (const x of options) {
        if (s.taken.includes(x.c.p.id)) continue;
        next.push({ value: s.value + x.value, spent: s.spent + x.bonus, taken: [...s.taken, x.c.p.id], out: [...s.out, { pick, candidate: x.c, bonus: x.bonus }] });
      }
    }
    const feasible = next.filter((s) => s.spent + fillersAfter[i] <= cap);
    // Locked players can blow the pool on their own. Then show the cheapest way through instead of nothing.
    const pool = feasible.length ? feasible : next.sort((a, b) => a.spent - b.spent).slice(0, 20);
    const last = i === picks.length - 1;
    const score = (s: State) => s.value + (last ? 0 : ((cap - s.spent - fillersAfter[i]) / cap) * totalValue * 0.8);
    states = pool.sort((a, b) => score(b) - score(a)).slice(0, opt.beam ?? 400);
  });
  return states[0].out;
}

export interface Pairing { save: Assignment; spend: Assignment; saved: number; extra: number }

/** The classic play: a cheap senior at one pick pays for a prep star at another. */
export function findPairings(assignments: Assignment[]): Pairing[] {
  const used = new Set<number>();
  const savers = assignments.filter((a) => a.candidate && !isPrep(a.candidate.p) && a.bonus < a.pick.slot * 0.92).sort((a, b) => b.pick.slot - b.bonus - (a.pick.slot - a.bonus));
  return assignments
    .filter((a) => a.candidate && isPrep(a.candidate.p) && a.bonus > a.pick.slot * 1.08)
    .sort((a, b) => b.bonus - b.pick.slot - (a.bonus - a.pick.slot))
    .flatMap((spend) => {
      const save = savers.find((s) => !used.has(s.pick.overall));
      if (!save) return [];
      used.add(save.pick.overall);
      return [{ save, spend, saved: save.pick.slot - save.bonus, extra: spend.bonus - spend.pick.slot }];
    });
}

export interface MockPick { pick: DraftPick; team: Team; candidate: Candidate; fit: number; reason: string }

/** Each club takes the best team value left. A reach is discounted 1.5% per spot and a slider gains 2%, up to 40%. */
export function mockFirstRound(teams: Team[], order: DraftPick[], board: Candidate[], riskAdjusted: boolean): MockPick[] {
  const left = new Set(board);
  const out: MockPick[] = [];
  for (const pick of order) {
    const team = teams.find((t) => t.abbr === pick.team)!;
    const scored = [...left].map((c) => {
      const slide = pick.overall - industryPick(c);
      return { c, score: teamValue(team, c, riskAdjusted) * (slide < 0 ? 0.985 ** -slide : Math.min(1.4, 1.02 ** slide)) };
    }).sort((a, b) => b.score - a.score);
    if (!scored.length) break;
    const { c } = scored[0];
    left.delete(c);
    const need = needFor(team, c.p.position);
    const slide = pick.overall - industryPick(c);
    out.push({
      pick, team, candidate: c, fit: Math.round(need),
      reason: slide >= 5 ? `Slid ${slide} spots` : need >= 62 ? `Fills a need at ${c.p.position}` : slide <= -8 ? 'Model is higher than the industry' : 'Best player available',
    });
  }
  return out;
}

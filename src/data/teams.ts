import type { Position } from '../types.ts';
import slots from './slotValues.json' with { type: 'json' };
import teamData from './teams.json' with { type: 'json' };

export type NeedGroup = Exclude<Position, 'SWG'>;
export const NEED_GROUPS: NeedGroup[] = ['C', '1B', '2B', '3B', 'SS', 'CF', 'COF', 'SP', 'RP'];

export interface Team {
  abbr: string; name: string; division: string; color: string; farmRank: number; draftSlot: number;
  cbtPenaltyRisk: boolean; pool2026: number; topProspects: { name: string; position: string }[];
  /** 0-100 by position. 50 is an average club; higher is a bigger hole. */
  needs: Record<NeedGroup, number>;
  farmDepth: Record<NeedGroup, number>;
}
export interface DraftPick { overall: number; round: number; team: string; slot: number }

/** 2026 slot value for an overall pick. Picks past the published list get the last value. */
export const slotValue = (overall: number) => slots.values[Math.min(slots.values.length, Math.max(1, Math.round(overall))) - 1];

const FARM_GROUP: Record<string, NeedGroup[]> = { OF: ['COF', 'CF'], RHP: ['SP', 'RP'], LHP: ['SP', 'RP'], SS: ['SS', '2B', '3B'], '3B': ['3B', '1B'], '2B': ['2B'], '1B': ['1B'], C: ['C'] };

/** 0-100 strength of the system at each position: overall farm rank sets the floor and ranked prospects add to it. */
export function farmDepth(farmRank: number, top: Team['topProspects']): Record<NeedGroup, number> {
  const base = 45 - (farmRank - 1) * 0.8;
  const out = Object.fromEntries(NEED_GROUPS.map((g) => [g, base])) as Record<NeedGroup, number>;
  for (const p of top) (FARM_GROUP[p.position] ?? []).forEach((g, i) => { out[g] += i ? 9 : 20; });
  for (const g of NEED_GROUPS) out[g] = Math.round(Math.min(95, out[g]));
  return out;
}

/** Farm depth and, when the pipeline has run, big-league production by position count equally. */
export function buildTeams(measured: { abbr: string; needs: Record<string, number> }[] = []): Team[] {
  const mlb = new Map(measured.map((m) => [m.abbr, m.needs]));
  const depths = teamData.teams.map((t) => farmDepth(t.farmRank, t.topProspects));
  const average = (g: NeedGroup) => depths.reduce((s, d) => s + d[g], 0) / depths.length;
  return teamData.teams.map((t, i) => {
    const depth = depths[i];
    const farmNeed = (g: NeedGroup) => Math.max(5, Math.min(95, 50 + average(g) - depth[g])); // 50 is an average system
    const roster = mlb.get(t.abbr);
    const needs = Object.fromEntries(NEED_GROUPS.map((g) => [g, Math.round(roster?.[g] != null ? 0.5 * roster[g] + 0.5 * farmNeed(g) : farmNeed(g))]));
    return { ...t, farmDepth: depth, needs: needs as Team['needs'] };
  });
}

/** Ten rounds in projected order. Compensation and competitive-balance picks are left out because they are not set. */
export const DRAFT_ORDER: DraftPick[] = (() => {
  const order = [...teamData.teams].sort((a, b) => a.draftSlot - b.draftSlot);
  return Array.from({ length: 300 }, (_, i) => ({ overall: i + 1, round: Math.floor(i / 30) + 1, team: order[i % 30].abbr, slot: slotValue(i + 1) }));
})();
export const picksFor = (abbr: string) => DRAFT_ORDER.filter((p) => p.team === abbr);

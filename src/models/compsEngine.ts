/**
 * Historical comps: cosine similarity between a prospect's future tools plus frame and a pool of big leaguers.
 * Every axis is first turned into a z-score against the pool, so the angle reflects the shape of the player
 * (what stands out) rather than the fact that all grades are positive numbers. Players from another position lose 0.15.
 */
import { HISTORICAL_PLAYERS, HITTER_KEYS, PITCHER_KEYS, type HistoricalPlayer } from '../data/historicalComps.ts';
import type { Component, Kind, Prospect } from '../types.ts';
import type { Evaluation, Grades } from './archetypeEngine.ts';
import { clamp } from './translationEngine.ts';

export interface Comp { player: HistoricalPlayer; similarity: number }
export interface CompSet {
  comps: Comp[];
  outcomes: { label: string; percentile: number; grade: number; comp: HistoricalPlayer }[];
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] ** 2;
    nb += b[i] ** 2;
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

const pools: Record<Kind, { players: HistoricalPlayer[]; mean: number[]; sd: number[] }> = { hitter: makePool('hitter'), pitcher: makePool('pitcher') };

function makePool(kind: Kind) {
  const players = HISTORICAL_PLAYERS.filter((p) => p.kind === kind);
  const rows = players.map((p) => [...p.vector, p.height, p.weight]);
  const mean = rows[0].map((_, i) => rows.reduce((s, r) => s + r[i], 0) / rows.length);
  const sd = mean.map((m, i) => Math.sqrt(rows.reduce((s, r) => s + (r[i] - m) ** 2, 0) / rows.length));
  return { players, mean, sd };
}

/** Catchers are graded on receiving instead of a general field grade. */
function fieldGrade(g: Grades): number | undefined {
  return g.receiving && g.field ? 0.7 * g.receiving.f + 0.3 * g.field.f : (g.receiving ?? g.field)?.f;
}

export function comparePlayers(p: Prospect, ev: Evaluation, k = 10): CompSet | null {
  const keys: readonly Component[] = p.kind === 'hitter' ? HITTER_KEYS : PITCHER_KEYS;
  const vector = keys.map((c) => (c === 'field' ? fieldGrade(ev.grades) : ev.grades[c]?.f));
  if (vector.filter((v) => v == null).length > 2) return null;
  const pool = pools[p.kind];
  const known = [...vector, p.heightIn, p.weightLbs];
  const used = known.flatMap((v, i) => (v == null ? [] : [i]));
  // Frame matters less than tools.
  const norm = (row: (number | undefined)[]) => used.map((i) => ((row[i]! - pool.mean[i]) / pool.sd[i]) * (i >= 7 ? 0.6 : 1));
  const mine = norm(known);
  const samePosition = ({ player }: Pick<Comp, 'player'>) => player.positions.includes(p.position === 'SWG' ? 'RP' : p.position);
  const comps = pool.players
    .map((player) => ({ player, similarity: clamp(cosine(mine, norm([...player.vector, player.height, player.weight])) - (samePosition({ player }) ? 0 : 0.15), -1, 0.99) }))
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, k);
  return { comps, outcomes: projectOutcomes(comps.filter(samePosition).length >= 3 ? comps.filter(samePosition) : comps, ev) };
}

/**
 * Outcome grades come from the projection itself (FV and its spread). Each is then named with the closest comp
 * whose career landed near that grade, so the name explains the number instead of setting it.
 */
function projectOutcomes(comps: Comp[], ev: Evaluation): CompSet['outcomes'] {
  const taken = new Set<string>();
  return [
    { label: 'Ceiling', percentile: 90, grade: ev.high },
    { label: 'Median', percentile: 50, grade: ev.fv },
    { label: 'Floor', percentile: 10, grade: ev.low },
  ].map((o) => {
    const cost = (c: Comp) => Math.abs(c.player.outcome - o.grade) - 12 * c.similarity;
    const comp = comps.filter((c) => !taken.has(c.player.name)).sort((a, b) => cost(a) - cost(b))[0].player;
    taken.add(comp.name);
    return { ...o, comp };
  });
}

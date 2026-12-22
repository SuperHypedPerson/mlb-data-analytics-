import { RotateCcw, Save, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { GradeBadge, LevelPill, Section, Slider, Tag, TranslationShift } from '../components/ui.tsx';
import { PROSPECTS } from '../data/sources.ts';
import { stat, STAT_LABEL } from '../format.ts';
import { COMPONENTS, componentsFor, DEFAULT_WEIGHTS, POSITION_LABEL, POSITIONS, WEIGHT_PRESETS } from '../models/archetypeEngine.ts';
import { DEFAULT_TRANSLATION } from '../models/translationEngine.ts';
import { buildRows, useStore, type TranslationSettings } from '../state/store.tsx';
import type { Component, Position, TierKey } from '../types.ts';

const TIERS: TierKey[] = ['P4', 'CAPE', 'MID', 'JUCO_ELITE', 'JUCO', 'D2', 'D3', 'SHOWCASE', 'HS'];
const NO_CHANGES: TranslationSettings = { multipliers: {}, statWeights: {} };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function ScoutingLab() {
  const s = useStore();
  const [pos, setPos] = useState<Position>('SS');
  const [name, setName] = useState('');
  const w = s.weights[pos];
  const total = Object.values(w).reduce((a, b) => a + b, 0);
  const presets = [...WEIGHT_PRESETS, ...s.presets];
  const setWeight = (c: Component, v: number) => s.set({ weights: { ...s.weights, [pos]: { ...w, [c]: v } } });
  const setT = (patch: Partial<TranslationSettings>) => s.set((o) => ({ translation: { ...o.translation, ...patch } }));
  const t = s.translation;

  const before = useMemo(() => new Map(buildRows(PROSPECTS[s.source], DEFAULT_TRANSLATION, { ...s, weights: DEFAULT_WEIGHTS }).map((r) => [r.p.id, r.rank])), [s.source, s.lens, s.riskAdjusted, s.myGrades]);
  const top = s.rows.slice(0, 12);
  const atPosition = s.rows.filter((r) => r.p.position === pos).slice(0, 5);
  const examples = (['HS', 'SHOWCASE', 'JUCO_ELITE', 'MID'] as TierKey[]).flatMap((tier) => {
    const rows = s.rows.filter((r) => r.ev.translation.lines.some((l) => l.tier === tier));
    const row = rows.find((r) => r.p.kind === 'hitter') ?? rows[0];
    const line = row?.ev.translation.lines.find((l) => l.tier === tier);
    return row && line ? [{ tier, row, line }] : [];
  });

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[1fr_340px]">
      <div className="space-y-4">
        <Section title="Position weights" help="fv" aside={
          <button type="button" className="btn h-8" disabled={same(w, DEFAULT_WEIGHTS[pos])} onClick={() => s.set({ weights: { ...s.weights, [pos]: DEFAULT_WEIGHTS[pos] } })}><RotateCcw size={13} />Reset {POSITION_LABEL[pos].toLowerCase()}</button>
        }>
          <div className="mb-4 flex flex-wrap gap-1.5" role="group" aria-label="Position">
            {POSITIONS.map((p) => (
              <button key={p} type="button" aria-pressed={p === pos} onClick={() => setPos(p)} title={POSITION_LABEL[p]} className={`btn h-8 px-2.5 ${p === pos ? 'btn-primary' : ''}`}>
                {p}{!same(s.weights[p], DEFAULT_WEIGHTS[p]) && <span className={`size-1.5 rounded-full ${p === pos ? 'bg-on-accent' : 'bg-accent'}`} title="Edited" />}
              </button>
            ))}
          </div>
          <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
            {componentsFor(pos).map((c) => (
              <Slider key={c} label={COMPONENTS[c].label} hint={COMPONENTS[c].hint} value={w[c] ?? 0} min={0} max={60} step={1} changed={w[c] !== DEFAULT_WEIGHTS[pos][c]} format={(v) => `${total ? Math.round((v / total) * 100) : 0}%`} onChange={(v) => setWeight(c, v)} />
            ))}
          </div>
          {total === 0 && <p className="mt-3 text-[13px] text-bad">Every weight is zero, so these players are ranked on performance alone.</p>}
          <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-line pt-4">
            <span className="text-[13px] text-ink-2">Presets for all positions</span>
            {presets.map((p) => (
              <span key={p.id} className="inline-flex">
                <button type="button" className={`btn h-8 ${same(p.weights, s.weights) ? 'btn-primary' : ''}`} title={'note' in p ? String(p.note) : undefined} onClick={() => s.set({ weights: p.weights })}>{p.label}</button>
                {!('note' in p) && <button type="button" className="btn ml-0.5 h-8 px-2" aria-label={`Delete preset ${p.label}`} onClick={() => s.set((o) => ({ presets: o.presets.filter((x) => x.id !== p.id) }))}><Trash2 size={13} /></button>}
              </span>
            ))}
            <form className="ml-auto flex gap-1.5" onSubmit={(e) => { e.preventDefault(); const label = name.trim(); if (!label) return; s.set((o) => ({ presets: [...o.presets, { id: `mine-${Date.now()}`, label, weights: o.weights }] })); setName(''); }}>
              <input className="field h-8 w-36" placeholder="Name these weights" aria-label="Preset name" value={name} onChange={(e) => setName(e.target.value)} />
              <button type="submit" className="btn h-8" disabled={!name.trim()}><Save size={13} />Save</button>
            </form>
          </div>
        </Section>

        <Section title="Competition translation" help="translation" aside={
          <button type="button" className="btn h-8" disabled={same(t, NO_CHANGES)} onClick={() => s.set({ translation: NO_CHANGES })}><RotateCcw size={13} />Reset translation</button>
        }>
          <p className="mb-4 max-w-prose text-[13px] text-ink-2">A multiplier of 1.00 means the level plays like the SEC or ACC. Lower it and every stat from that level is worth less.</p>
          <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
            {TIERS.map((k) => (
              <Slider key={k} label={DEFAULT_TRANSLATION.tiers[k].label} hint={`Tier ${DEFAULT_TRANSLATION.tiers[k].tier}`} value={s.cfg.tiers[k].multiplier} min={0.4} max={1.15} step={0.01} changed={t.multipliers[k] != null} format={(v) => v.toFixed(2)} onChange={(v) => setT({ multipliers: { ...t.multipliers, [k]: v } })} />
            ))}
          </div>
          <h4 className="mt-6 mb-3 text-[13px] font-semibold">How much box-score stats count, when tracking data exists</h4>
          <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
            {(['P4', 'MID', 'SHOWCASE', 'HS'] as TierKey[]).map((k) => (
              <Slider key={k} label={DEFAULT_TRANSLATION.tiers[k].label} value={s.cfg.tiers[k].statWeight} min={0} max={1} step={0.05} changed={t.statWeights[k] != null} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setT({ statWeights: { ...t.statWeights, [k]: v } })} />
            ))}
          </div>
          <h4 className="mt-6 mb-3 text-[13px] font-semibold">Model settings</h4>
          <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
            <Slider label="Age points per year" hint="For being young for the class" value={s.cfg.agePointsPerYear} min={0} max={8} step={0.5} changed={t.agePointsPerYear != null} onChange={(v) => setT({ agePointsPerYear: v })} />
            <Slider label="Regional strength" hint="CA, TX, FL and GA vs. cold states" value={t.regionScale ?? 1} min={0} max={3} step={0.25} changed={t.regionScale != null} format={(v) => `${v.toFixed(2)}x`} onChange={(v) => setT({ regionScale: v })} />
            <Slider label="Level gap size" hint="SDs lost per full multiplier point" value={s.cfg.gapScaleSD} min={1} max={9} step={0.5} changed={t.gapScaleSD != null} onChange={(v) => setT({ gapScaleSD: v })} />
            <Slider label="Performance share of FV" hint="The rest comes from tools" value={s.cfg.performanceWeight} min={0} max={0.7} step={0.05} changed={t.performanceWeight != null} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setT({ performanceWeight: v })} />
          </div>
          <div className="mt-6 border-t border-line pt-4">
            <h4 className="mb-2 text-[13px] font-semibold">What these settings do to lines on this board</h4>
            <div className="divide-y divide-line">
              {examples.map(({ tier, row, line }) => {
                const key = row.p.kind === 'hitter' ? 'avg' : 'kPct';
                const v = line.stats[key];
                return (
                  <div key={tier} className="grid items-center gap-x-4 gap-y-1 py-2 sm:grid-cols-[210px_150px_1fr]">
                    <span className="text-[13px]"><b>{row.p.name}</b> <LevelPill level={line.line.level} /></span>
                    <span className="text-[13px] text-ink-2 tabular-nums">{v && `${STAT_LABEL[key]} ${stat(key, v.raw)} to ${stat(key, v.translated)}`}</span>
                    <TranslationShift raw={line.rawScore} d1e={line.d1eScore} wide />
                  </div>
                );
              })}
            </div>
          </div>
        </Section>
      </div>

      <aside className="space-y-4 xl:sticky xl:top-20">
        <Section title="Live board">
          <p className="mb-2 text-xs text-ink-2">Movement is against the default settings.</p>
          <ol>
            {top.map((r) => {
              const move = (before.get(r.p.id) ?? r.rank) - r.rank;
              return (
                <li key={r.p.id} className="flex items-center gap-2 border-b border-line py-1.5 last:border-0">
                  <span className="w-6 text-[13px] font-bold tabular-nums">{r.rank}</span>
                  <button type="button" className="min-w-0 flex-1 truncate text-left text-[13px] font-medium hover:text-accent" onClick={() => s.open(r.p.id)}>{r.p.name} <span className="text-ink-3">{r.p.position}</span></button>
                  {move !== 0 && <Tag tone={move > 0 ? 'good' : 'bad'}>{move > 0 ? `Up ${move}` : `Down ${-move}`}</Tag>}
                  {r.score != null && <GradeBadge grade={r.score} size="sm" />}
                </li>
              );
            })}
          </ol>
        </Section>
        <Section title={`Top ${POSITION_LABEL[pos].toLowerCase()} group`}>
          {atPosition.length ? <ol>{atPosition.map((r) => (
            <li key={r.p.id} className="flex items-center gap-2 border-b border-line py-1.5 text-[13px] last:border-0">
              <span className="w-6 font-bold tabular-nums">{r.rank}</span><button type="button" className="min-w-0 flex-1 truncate text-left font-medium hover:text-accent" onClick={() => s.open(r.p.id)}>{r.p.name}</button><span className="text-ink-2 tabular-nums">{r.score?.toFixed(1) ?? '-'}</span>
            </li>))}</ol> : <p className="text-[13px] text-ink-2">Nobody at this position on the current board.</p>}
        </Section>
      </aside>
    </div>
  );
}

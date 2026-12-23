import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { CompareRadar, SERIES } from '../components/charts.tsx';
import { GradeBadge, LevelPill, levelsOf, RangeWhisker, RISK_TONE, Section, Tag, TranslationShift } from '../components/ui.tsx';
import { chance, height, metric, METRICS, money, schoolLine, stat, STAT_LABEL } from '../format.ts';
import { ARCHETYPES, COMPONENTS } from '../models/archetypeEngine.ts';
import { DEFAULT_TRANSLATION } from '../models/translationEngine.ts';
import { askingPrice, signability } from '../models/warRoom.ts';
import { useStore, type BoardRow } from '../state/store.tsx';
import type { Component, Kind } from '../types.ts';

const mainLine = (r: BoardRow) => [...r.ev.translation.lines].sort((a, b) => b.line.n * b.multiplier - a.line.n * a.multiplier)[0];

export function Compare() {
  const s = useStore();
  const rows = s.compare.flatMap((id) => s.byId.get(id) ?? []);
  const kinds = [...new Set(rows.map((r) => r.p.kind))];
  const add = (
    <select className="field w-64" aria-label="Add a player" value="" disabled={rows.length >= 4} onChange={(e) => e.target.value && s.toggleCompare(e.target.value)}>
      <option value="">{rows.length >= 4 ? 'Four players is the limit' : 'Add a player'}</option>
      {[...s.rows].sort((a, b) => a.p.name.localeCompare(b.p.name)).filter((r) => !s.compare.includes(r.p.id)).map((r) => <option key={r.p.id} value={r.p.id}>{r.p.name}, {r.p.position} ({r.p.draftYear})</option>)}
    </select>
  );
  if (rows.length < 2) {
    const prep = s.rows.find((r) => r.graded && r.p.level === 'HS_PREP' && r.p.kind === 'hitter');
    const college = s.rows.find((r) => r.p.level === 'NCAA_D1' && r.p.position === prep?.p.position) ?? s.rows.find((r) => r.p.level === 'NCAA_D1' && r.p.kind === 'hitter');
    return (
      <Section title="Compare prospects">
        <p className="mb-4 max-w-prose text-sm text-ink-2">{rows.length === 1 ? `${rows[0].p.name} is selected. Add at least one more player.` : 'Pick two to four players. They can come from different levels: high school stats are translated before they are compared.'}</p>
        <div className="flex flex-wrap gap-2">{add}{prep && college && <button type="button" className="btn btn-primary" onClick={() => s.set({ compare: [prep.p.id, college.p.id] })}>Try {prep.p.name} vs. {college.p.name}</button>}</div>
      </Section>
    );
  }

  const grid = { gridTemplateColumns: `150px repeat(${rows.length}, minmax(150px, 1fr))` };
  const Line = ({ label, cells }: { label: string; cells: ReactNode[] }) => (
    <div role="row" className="grid items-center gap-3 border-b border-line py-2 text-[13px] last:border-0" style={grid}>
      <span role="rowheader" className="text-ink-2">{label}</span>{cells.map((c, i) => <div role="cell" key={rows[i].p.id}>{c ?? <span className="text-ink-3">-</span>}</div>)}
    </div>
  );
  const metricsUsed = Object.keys(METRICS).filter((k) => rows.some((r) => r.p.tracking[k] != null));
  const tools = (Object.keys(COMPONENTS) as Component[]).filter((c) => rows.some((r) => r.ev.grades[c]));

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center gap-2 p-3">
        {rows.map((r, i) => (
          <span key={r.p.id} className="inline-flex h-9 items-center gap-2 rounded-lg border border-line-strong pr-1 pl-3 text-[13px] font-medium">
            <svg width="20" height="4" aria-hidden><line x1="0" x2="20" y1="2" y2="2" stroke={SERIES[i].color} strokeWidth="3" strokeDasharray={SERIES[i].dash} /></svg>{r.p.name}
            <button type="button" className="rounded p-1 text-ink-3 hover:text-ink" aria-label={`Remove ${r.p.name}`} onClick={() => s.toggleCompare(r.p.id)}><X size={14} /></button>
          </span>
        ))}
        {add}
        <button type="button" className="btn ml-auto" onClick={() => s.set({ compare: [] })}>Clear all</button>
      </div>

      <div className="card overflow-x-auto p-4">
        <div role="table" aria-label="Prospect comparison" className="min-w-[560px]">
          <div role="row" className="grid gap-3 border-b border-line-strong pb-3" style={grid}>
            <span />{rows.map((r) => (
              <div role="columnheader" key={r.p.id}>
                <button type="button" className="text-left text-[15px] font-bold hover:text-accent" onClick={() => s.open(r.p.id)}>{r.p.name}</button>
                <p className="mb-1 text-xs text-ink-2">{r.p.position}, {schoolLine(r.p)}</p>
                <div className="flex flex-wrap gap-1">{levelsOf(r.p).map((l) => <LevelPill key={l} level={l} />)}</div>
              </div>))}
          </div>
          <Line label="Present / future" cells={rows.map((r) => (r.graded ? <span className="flex items-center gap-1.5"><GradeBadge grade={r.ev.present} label="Present" /><GradeBadge grade={r.ev.fv} label="Future" /><span className="text-xs text-ink-3">{r.ev.fv.toFixed(1)}</span></span> : null))} />
          <Line label="Risk-adjusted FV" cells={rows.map((r) => (r.graded ? <b>{r.ev.riskAdjustedFv.toFixed(1)}</b> : null))} />
          <Line label="Range" cells={rows.map((r) => (r.graded ? <RangeWhisker ev={r.ev} wide /> : null))} />
          <Line label="Raw to D1E" cells={rows.map((r) => <TranslationShift raw={r.ev.translation.rawScore} d1e={r.ev.translation.d1eScore} wide />)} />
          <Line label="Risk and ETA" cells={rows.map((r) => (r.graded ? <span><Tag tone={RISK_TONE[r.ev.risk]}>{r.ev.risk}</Tag> {r.ev.eta}</span> : null))} />
          <Line label="Age, draft year" cells={rows.map((r) => `${r.p.age.toFixed(1)}${r.p.ageEstimated ? ' est.' : ''}, ${r.p.draftYear}`)} />
          {rows.some((r) => r.p.draft) && <Line label="Draft chance" cells={rows.map((r) => (r.p.draft ? <b>{chance(r.p.draft.chance)}</b> : null))} />}
          <Line label="Frame" cells={rows.map((r) => [height(r.p.heightIn), r.p.weightLbs && `${r.p.weightLbs} lb`].filter(Boolean).join(', ') || null)} />
          <Line label="Price" cells={rows.map((r) => { const c = { p: r.p, ev: r.ev, rank: r.rank }; return r.p.askMultiplier ? `${money(askingPrice(c))}, ${signability(c).toLowerCase()}` : null; })} />
        </div>
      </div>

      <div className={`grid gap-4 ${kinds.length > 1 ? 'lg:grid-cols-2' : ''}`}>
        {kinds.map((k) => <Section key={k} title={kinds.length > 1 ? `Future tools, ${k}s` : 'Future tools'}><CompareRadar players={rows.flatMap((r, series) => (r.p.kind === k ? [{ name: r.p.name, grades: r.ev.grades, series }] : []))} /></Section>)}
      </div>

      {kinds.map((k: Kind) => (
        <Section key={k} title={kinds.length > 1 ? `Translated stats, ${k}s` : 'Translated stats (D1E)'} help="translation">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px]">
              <thead><tr className="border-b border-line"><th className="th pl-0">Largest sample, raw in grey</th>{Object.keys(DEFAULT_TRANSLATION.stats[k]).map((x) => <th key={x} className="th text-right">{STAT_LABEL[x]}</th>)}</tr></thead>
              <tbody>{rows.filter((r) => r.p.kind === k).map((r) => { const l = mainLine(r); return (
                <tr key={r.p.id} className="border-b border-line text-[13px] last:border-0"><td className="td pl-0"><b>{r.p.name}</b> {l && <LevelPill level={l.line.level} />}</td>
                  {Object.keys(DEFAULT_TRANSLATION.stats[k]).map((x) => { const v = l?.stats[x]; return <td key={x} className="td text-right">{v ? <><b>{stat(x, v.translated)}</b><br /><span className="text-xs text-ink-3">{stat(x, v.raw)}</span></> : '-'}</td>; })}
                </tr>); })}</tbody>
            </table>
          </div>
        </Section>
      ))}

      <div className="card overflow-x-auto p-4">
        <div role="table" aria-label="Tools, archetypes and measurables" className="min-w-[560px]">
          <h3 className="mb-1 text-[15px] font-semibold">Tools, present / future</h3>
          {tools.length ? tools.map((c) => <Line key={c} label={COMPONENTS[c].label} cells={rows.map((r) => { const g = r.ev.grades[c]; return g ? <span className="flex gap-1"><GradeBadge grade={g.p} size="sm" /><GradeBadge grade={g.f} size="sm" /></span> : null; })} />) : <p className="text-[13px] text-ink-2">No tool grades for these players.</p>}
          <h3 className="mt-5 mb-1 text-[15px] font-semibold">Archetype fit</h3>
          {ARCHETYPES.filter((a) => kinds.includes(a.kind)).map((a) => <Line key={a.id} label={a.short} cells={rows.map((r) => { const f = r.ev.fits.find((x) => x.archetype.id === a.id); return f ? `${Math.round(f.fit)}%` : null; })} />)}
          {metricsUsed.length > 0 && <h3 className="mt-5 mb-1 text-[15px] font-semibold">Measurables</h3>}
          {metricsUsed.map((k) => <Line key={k} label={METRICS[k].label} cells={rows.map((r) => (r.p.tracking[k] != null ? metric(k, r.p.tracking[k]) : null))} />)}
        </div>
      </div>
    </div>
  );
}

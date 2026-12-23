import { ArrowDown, ArrowUp, Search, TriangleAlert, X } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { DissentTag, GradeBadge, HelpButton, LevelPill, levelsOf, RangeWhisker, RISK_TONE, SIGN_TONE, Tag, TranslationShift } from '../components/ui.tsx';
import { LEVEL_LABEL, money, schoolLine } from '../format.ts';
import { ARCHETYPES, POSITION_LABEL, POSITIONS, WEIGHT_PRESETS, type PositionWeights } from '../models/archetypeEngine.ts';
import type { RiskLevel } from '../models/riskEngine.ts';
import { askingPrice, signability, type SignabilityFlag } from '../models/warRoom.ts';
import { LENS_LABEL, useStore, type BoardRow, type Lens } from '../state/store.tsx';
import type { Level } from '../types.ts';

const RISKS: RiskLevel[] = ['Low', 'Moderate', 'High', 'Extreme'];
const EMPTY = { q: '', year: '', level: '', position: '', archetype: '', risk: '', sign: '', review: false };
type SortKey = 'rank' | 'name' | 'position' | 'present' | 'fv' | 'upside' | 'd1e' | 'fit' | 'risk' | 'eta' | 'ask';

const sameWeights = (a: PositionWeights, b: PositionWeights) => JSON.stringify(a) === JSON.stringify(b);

function Select({ label, value, onChange, children }: { label: string; value: string; onChange: (v: string) => void; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs font-medium text-ink-2">
      {label}
      <select className="field font-normal" value={value} onChange={(e) => onChange(e.target.value)}>{children}</select>
    </label>
  );
}

export function BigBoard() {
  const s = useStore();
  const [f, setF] = useState(EMPTY);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'rank', dir: 1 });
  const patch = (p: Partial<typeof EMPTY>) => setF((x) => ({ ...x, ...p }));

  const years = useMemo(() => [...new Set(s.rows.map((r) => r.p.draftYear))].sort(), [s.rows]);
  const levels = useMemo(() => [...new Set(s.rows.flatMap((r) => levelsOf(r.p)))], [s.rows]);
  const fitOf = (r: BoardRow) => (f.archetype ? r.ev.fits.find((x) => x.archetype.id === f.archetype) : r.ev.fits[0]);
  const candidate = (r: BoardRow) => ({ p: r.p, ev: r.ev, rank: r.rank });

  const shown = useMemo(() => {
    const q = f.q.trim().toLowerCase();
    const value = (r: BoardRow): number | string => {
      switch (sort.key) {
        case 'rank': return r.rank;
        case 'name': return r.p.name;
        case 'position': return POSITIONS.indexOf(r.p.position);
        case 'present': return r.graded ? r.ev.present : -1;
        case 'fv': return r.score ?? -1;
        case 'upside': return r.graded ? r.ev.high : -1;
        case 'd1e': return r.ev.translation.d1eScore ?? -1;
        case 'fit': return fitOf(r)?.fit ?? -1;
        case 'risk': return r.ev.sd;
        case 'eta': return r.ev.eta;
        case 'ask': return askingPrice(candidate(r));
      }
    };
    return s.rows
      .filter((r) =>
        (!q || `${r.p.name} ${r.p.school} ${r.p.conference ?? ''} ${r.p.state ?? ''}`.toLowerCase().includes(q)) &&
        (!f.year || r.p.draftYear === Number(f.year)) &&
        (!f.level || levelsOf(r.p).includes(f.level as Level)) &&
        (!f.position || (f.position === 'hitter' || f.position === 'pitcher' ? r.p.kind === f.position : r.p.position === f.position)) &&
        (!f.archetype || (fitOf(r)?.fit ?? 0) >= 50) &&
        (!f.risk || (r.graded && r.ev.risk === f.risk)) &&
        (!f.sign || signability(candidate(r)) === f.sign) &&
        (!f.review || r.dissent))
      .sort((a, b) => {
        const x = value(a), y = value(b);
        return (typeof x === 'string' ? x.localeCompare(y as string) : x - (y as number)) * sort.dir || a.rank - b.rank;
      });
  }, [s.rows, f, sort]);

  const active = Object.values(f).some(Boolean);
  const review = s.rows.filter((r) => r.dissent).length;
  const presets = [...WEIGHT_PRESETS, ...s.presets];
  const preset = presets.find((p) => sameWeights(p.weights, s.weights))?.id ?? 'custom';

  const header = (key: SortKey, label: string, first: 1 | -1 = -1, help?: string) => (
    <th className="th" aria-sort={sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <span className="inline-flex items-center gap-0.5">
        <button type="button" className="inline-flex items-center gap-1 hover:text-ink" onClick={() => setSort((o) => (o.key === key ? { key, dir: o.dir === 1 ? -1 : 1 } : { key, dir: first }))}>
          {label}{sort.key === key && (sort.dir === 1 ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
        </button>
        {help && <HelpButton topic={help} label={`About ${label}`} />}
      </span>
    </th>
  );

  return (
    <div className="space-y-4">
      <div className="card p-3">
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 xl:grid-cols-8">
          <label className="col-span-2 flex flex-col gap-1 text-xs font-medium text-ink-2">
            Search
            <span className="relative">
              <Search size={14} className="absolute top-2.5 left-2.5 text-ink-3" />
              <input className="field w-full pl-8 font-normal" placeholder="Player, school, conference" value={f.q} onChange={(e) => patch({ q: e.target.value })} />
            </span>
          </label>
          <Select label="Draft year" value={f.year} onChange={(year) => patch({ year })}>
            <option value="">All years</option>{years.map((y) => <option key={y}>{y}</option>)}
          </Select>
          <Select label="Level" value={f.level} onChange={(level) => patch({ level })}>
            <option value="">All levels</option>{levels.map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
          </Select>
          <Select label="Position" value={f.position} onChange={(position) => patch({ position })}>
            <option value="">All positions</option><option value="hitter">All hitters</option><option value="pitcher">All pitchers</option>
            {POSITIONS.map((p) => <option key={p} value={p}>{POSITION_LABEL[p]}</option>)}
          </Select>
          <Select label="Archetype" value={f.archetype} onChange={(archetype) => { patch({ archetype }); setSort(archetype ? { key: 'fit', dir: -1 } : { key: 'rank', dir: 1 }); }}>
            <option value="">Any archetype</option>{ARCHETYPES.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
          </Select>
          <Select label="Risk" value={f.risk} onChange={(risk) => patch({ risk })}>
            <option value="">Any risk</option>{RISKS.map((r) => <option key={r}>{r}</option>)}
          </Select>
          <Select label="Signability" value={f.sign} onChange={(sign) => patch({ sign })}>
            <option value="">Any price</option>{(['Underslot', 'Slot', 'Overslot'] as SignabilityFlag[]).map((x) => <option key={x}>{x}</option>)}
          </Select>
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-2.5 border-t border-line pt-3">
          <Select label="Rank by" value={s.lens} onChange={(lens) => s.set({ lens: lens as Lens })}>
            {(Object.keys(LENS_LABEL) as Lens[]).map((l) => <option key={l} value={l}>{LENS_LABEL[l]}</option>)}
          </Select>
          <Select label="Weight preset" value={preset} onChange={(id) => { const p = presets.find((x) => x.id === id); if (p) s.set({ weights: p.weights }); }}>
            {preset === 'custom' && <option value="custom">Custom sliders</option>}
            {presets.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </Select>
          <button type="button" aria-pressed={f.review} className={`btn ${f.review ? 'border-bad! bg-bad-soft! text-bad!' : ''}`} onClick={() => patch({ review: !f.review })}>
            <TriangleAlert size={14} />Needs review ({review})
          </button>
          {active && <button type="button" className="btn" onClick={() => { setF(EMPTY); setSort({ key: 'rank', dir: 1 }); }}><X size={14} />Clear filters</button>}
          <p className="ml-auto self-center text-[13px] text-ink-2" aria-live="polite">{shown.length} of {s.rows.length} prospects</p>
        </div>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[1180px] border-collapse">
          <thead className="border-b border-line bg-raised">
            <tr>
              {header('rank', 'Rank', 1)}{header('name', 'Player', 1)}{header('position', 'Pos', 1)}{header('present', 'Now')}
              {header('fv', s.riskAdjusted ? 'FV, risk-adj.' : 'FV', -1, 'fv')}{header('upside', 'Range', -1, 'risk')}
              {header('d1e', 'Raw to D1E', -1, 'translation')}{header('fit', f.archetype ? 'Fit' : 'Best archetype', -1, 'fit')}
              {header('risk', 'Risk', 1)}{header('eta', 'ETA', 1)}{header('ask', 'Price', -1, 'warroom')}
              <th className="th">Compare</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const fit = fitOf(r);
              const c = candidate(r);
              const move = r.p.industryRank ? r.p.industryRank - r.rank : null;
              const picked = s.compare.includes(r.p.id);
              const full = !picked && s.compare.filter((id) => s.byId.has(id)).length >= 4;
              return (
                <tr key={r.p.id} className="cursor-pointer border-b border-line last:border-0 hover:bg-raised" onClick={() => s.open(r.p.id)}>
                  <td className="td w-16">
                    <span className="text-base font-bold">{r.score == null ? '-' : r.rank}</span>
                    {move != null && Math.abs(move) >= 5 && <span className="ml-1 text-xs text-ink-3" title={`Industry rank ${r.p.industryRank}`}>{move > 0 ? `+${move}` : move}</span>}
                  </td>
                  <td className="td">
                    <button type="button" className="text-left font-semibold hover:text-accent" onClick={(e) => { e.stopPropagation(); s.open(r.p.id); }}>{r.p.name}</button>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                      {levelsOf(r.p).map((l) => <LevelPill key={l} level={l} />)}
                      <span className="text-xs text-ink-2">{schoolLine(r.p)}, {r.p.draftYear}</span>
                    </div>
                  </td>
                  <td className="td font-semibold">{r.p.position}{r.p.kind === 'pitcher' && r.p.throws === 'L' ? <span className="ml-1 text-xs font-normal text-ink-3">LH</span> : null}</td>
                  <td className="td">{r.graded ? <GradeBadge grade={r.ev.present} size="sm" label="Present" /> : <span className="text-ink-3">-</span>}</td>
                  <td className="td">
                    {r.score == null ? <span className="text-xs text-ink-3">No grade</span> : <span className="flex items-center gap-1.5"><GradeBadge grade={r.score} label="Future value" /><span className="text-xs text-ink-3">{r.score.toFixed(1)}</span></span>}
                    {r.dissent && <div className="mt-1"><DissentTag spread={r.spread} /></div>}
                  </td>
                  <td className="td">{r.graded ? <RangeWhisker ev={r.ev} /> : <span className="text-ink-3">-</span>}</td>
                  <td className="td"><TranslationShift raw={r.ev.translation.rawScore} d1e={r.ev.translation.d1eScore} /></td>
                  <td className="td whitespace-nowrap">{fit ? <><span className="text-[13px]">{fit.archetype.short}</span> <b className="text-[13px]">{Math.round(fit.fit)}%</b></> : <span className="text-xs text-ink-3">Needs tool data</span>}</td>
                  <td className="td">{r.graded ? <Tag tone={RISK_TONE[r.ev.risk]}>{r.ev.risk}</Tag> : <span className="text-ink-3">-</span>}</td>
                  <td className="td">{r.ev.eta}</td>
                  <td className="td whitespace-nowrap">{r.p.askMultiplier ? <><span className="text-[13px]">{money(askingPrice(c))}</span><br /><Tag tone={SIGN_TONE[signability(c)]}>{signability(c)}</Tag></> : <span className="text-xs text-ink-3">Not set</span>}</td>
                  <td className="td text-center" onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" className="size-4 accent-(--accent)" checked={picked} disabled={full} title={full ? 'Four players is the limit' : undefined} aria-label={`Compare ${r.p.name}`} onChange={() => s.toggleCompare(r.p.id)} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!shown.length && <p className="p-10 text-center text-sm text-ink-2">No prospects match these filters. Clear one to see more.</p>}
      </div>
    </div>
  );
}

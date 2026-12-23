import { GitCompareArrows } from 'lucide-react';
import { MovementChart, ToolRadar } from '../components/charts.tsx';
import { Modal } from '../components/Modal.tsx';
import { DissentTag, GradeBadge, LevelPill, levelsOf, Meter, RangeWhisker, RISK_TONE, Section, SIGN_TONE, Tag, TranslationShift } from '../components/ui.tsx';
import { BASELINES, MLB_VECTORS } from '../data/sources.ts';
import { height, LEVEL_LABEL, metric, METRICS, money, ordinal, schoolLine, stat, STAT_LABEL } from '../format.ts';
import { COMPONENTS, componentsFor, POSITION_LABEL } from '../models/archetypeEngine.ts';
import { comparePlayers, cosine } from '../models/compsEngine.ts';
import { demographic, varianceLabel } from '../models/riskEngine.ts';
import { zScore, type TranslatedLine } from '../models/translationEngine.ts';
import { askingPrice, industryPick, leverage, signability } from '../models/warRoom.ts';
import { DraftOutlookSection } from './DraftOdds.tsx';
import { LENS_LABEL, useStore, type BoardRow, type Lens } from '../state/store.tsx';
import type { Prospect } from '../types.ts';

export function StatTable({ t, kind }: { t: TranslatedLine; kind: Prospect['kind'] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[420px]">
        <thead><tr className="border-b border-line"><th className="th pl-0">{t.line.label}, {Math.round(t.line.n)} {kind === 'hitter' ? 'PA' : 'IP'}</th>{Object.keys(t.stats).map((k) => <th key={k} className="th text-right">{STAT_LABEL[k]}</th>)}</tr></thead>
        <tbody>
          <tr className="border-b border-line text-ink-2"><td className="td pl-0">Raw</td>{Object.entries(t.stats).map(([k, v]) => <td key={k} className="td text-right">{stat(k, v.raw)}</td>)}</tr>
          <tr className="font-semibold"><td className="td pl-0">Translated (D1E)</td>{Object.entries(t.stats).map(([k, v]) => <td key={k} className="td text-right">{stat(k, v.translated)}</td>)}</tr>
        </tbody>
      </table>
    </div>
  );
}

/** Real big leaguers whose measured fastball sits closest. Hitters are skipped: the shared metrics are all power, so matches say little. */
function metricTwins(p: Prospect) {
  const used = ['fbVeloAvg', 'fbVeloMax', 'ivb', 'hbAbs', 'spinRate', 'vaa', 'extension'].filter((k) => p.tracking[k] != null);
  if (p.kind === 'hitter' || used.length < 4) return [];
  const norm = (m: Record<string, number>) => used.map((k) => zScore(m[k], BASELINES.mlbTracking[p.kind][k]));
  const mine = norm(p.tracking);
  return MLB_VECTORS.filter((v) => v.kind === p.kind).map((v) => ({ v, sim: cosine(mine, norm(v.metrics)) })).sort((a, b) => b.sim - a.sim).slice(0, 3);
}

export function ProspectDrawer({ row }: { row: BoardRow }) {
  const s = useStore();
  const { p, ev } = row;
  const t = ev.translation;
  const comps = comparePlayers(p, ev);
  const twins = metricTwins(p);
  const c = { p, ev, rank: row.rank };
  const ask = askingPrice(c);
  const inCompare = s.compare.includes(p.id);
  const compareFull = !inCompare && s.compare.filter((id) => s.byId.has(id)).length >= 4;
  const bio = [row.graded && `${ev.eta} ETA`, p.commitment && `Committed to ${p.commitment}`, height(p.heightIn), p.weightLbs && `${p.weightLbs} lb`, p.bats && p.throws && `Bats ${p.bats}, throws ${p.throws}`, `${p.age.toFixed(1)} years old${p.ageEstimated ? ' (estimated from class)' : ''}`].filter(Boolean);

  return (
    <Modal drawer onClose={() => s.open(null)} title={
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="text-xl font-bold">{p.name}</h2>
        <span className="text-sm text-ink-2">{POSITION_LABEL[p.position]}, {schoolLine(p)}</span>
        {levelsOf(p).map((l) => <LevelPill key={l} level={l} />)}
        {p.source === 'demo' && <Tag>Fictional demo player</Tag>}
      </div>
    }>
      <div className="space-y-4">
        <div className="card flex flex-wrap items-center gap-x-7 gap-y-4 p-4">
          {row.graded ? <>
          <div className="flex items-center gap-2.5"><GradeBadge grade={ev.present} size="lg" label="Present" /><span className="text-[13px] text-ink-2">Present</span></div>
          <div className="flex items-center gap-2.5"><GradeBadge grade={ev.fv} size="lg" label="Future value" /><span className="text-[13px] text-ink-2">Future value<br /><b className="text-ink">{ev.fv.toFixed(1)}</b>, risk-adjusted <b className="text-ink">{ev.riskAdjustedFv.toFixed(1)}</b></span></div>
          <div className="min-w-56 flex-1">
            <div className="mb-1 flex justify-between text-[13px]"><span className="text-ink-2">{Math.round(ev.low)} to {Math.round(ev.high)} FV, 80% range</span><b>{varianceLabel(ev.sd)}</b></div>
            <RangeWhisker ev={ev} wide axis />
          </div>
          <div className="flex flex-col items-start gap-1.5"><Tag tone={RISK_TONE[ev.risk]}>{ev.risk} risk</Tag><span className="text-xs text-ink-2">Ranked {row.rank} of {s.rows.length}</span></div>
          </> : <p className="flex-1 text-sm text-ink-2">Not graded. DiamondOS needs season stats or tracking data, and there are none public for this player.</p>}
          <button type="button" className="btn" disabled={compareFull} onClick={() => s.toggleCompare(p.id)}><GitCompareArrows size={15} />{inCompare ? 'Remove from compare' : compareFull ? 'Compare is full' : 'Add to compare'}</button>
          <p className="w-full border-t border-line pt-3 text-[13px] text-ink-2">{bio.join('  ·  ')}</p>
        </div>

        {p.draft && <DraftOutlookSection p={{ ...p, draft: p.draft }} />}

        <div className="grid gap-4 lg:grid-cols-2">
          <Section title="Tool grades" help="fv">
            <ToolRadar grades={ev.grades} position={p.position} />
            <ul className="mt-2 grid grid-cols-1 gap-x-5 gap-y-1.5 sm:grid-cols-2">
              {componentsFor(p.position).map((k) => {
                const g = ev.grades[k];
                return (
                  <li key={k} className="flex items-center gap-2 text-[13px]" title={COMPONENTS[k].hint}>
                    <span className="flex-1">{COMPONENTS[k].label}</span>
                    {g ? <><GradeBadge grade={g.p} size="sm" label="Present" /><span className="text-ink-3" aria-hidden>/</span><GradeBadge grade={g.f} size="sm" label="Future" /></> : <span className="text-xs text-ink-3">No data</span>}
                  </li>
                );
              })}
            </ul>
          </Section>

          <Section title="Archetype fit" help="fit">
            {ev.fits.length ? (
              <ul className="space-y-3">
                {ev.fits.slice(0, 4).map(({ archetype, fit }) => (
                  <li key={archetype.id}>
                    <div className="flex justify-between text-[13px]"><span className="font-medium">{archetype.label}</span><b className="tabular-nums">{Math.round(fit)}%</b></div>
                    <div className="my-1"><Meter value={fit} label={`${archetype.label} fit ${Math.round(fit)}%`} /></div>
                    <p className="text-xs text-ink-2">{archetype.note}</p>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-ink-2">Archetype fit needs tool grades or tracking data. Add them through a CSV import to see it.</p>}
          </Section>
        </div>

        <Section title="Raw vs. translated stats" help="translation">
          {t.lines.length ? (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="text-[13px] text-ink-2">All lines combined, raw score to D1E score</span>
                <div className="min-w-60 flex-1"><TranslationShift raw={t.rawScore} d1e={t.d1eScore} wide /></div>
              </div>
              {t.lines.map((l) => (
                <div key={l.line.label + l.line.level}>
                  <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-ink-2">
                    <LevelPill level={l.line.level} />
                    <span>{s.cfg.tiers[l.tier].label}{l.line.level === 'NCAA_D1' && l.line.conference ? `, ${l.line.conference}` : l.line.state ? `, ${l.line.state}` : ''}</span>
                    <span>Competition multiplier {l.multiplier.toFixed(2)}</span>
                    <span>Stats count {Math.round((Object.keys(p.tracking).length ? l.statWeight : 1) * 100)}%, tracking {Math.round((Object.keys(p.tracking).length ? 1 - l.statWeight : 0) * 100)}%</span>
                  </div>
                  <StatTable t={l} kind={p.kind} />
                </div>
              ))}
            </div>
          ) : <p className="text-sm text-ink-2">No stat lines on file.</p>}
        </Section>

        {row.graded && <Section title="Why this score">
          <dl className="grid gap-3 text-[13px] sm:grid-cols-2 lg:grid-cols-4">
            <div><dt className="text-ink-2">Weighted tools</dt><dd className="font-semibold">{ev.parts.tools == null ? 'No tool data' : `${ev.parts.tools.toFixed(1)} x ${Math.round(ev.parts.toolShare * 100)}%`}</dd></div>
            <div><dt className="text-ink-2">Performance, pro scale</dt><dd className="font-semibold">{ev.parts.performance == null ? 'No stats' : `${ev.parts.performance.toFixed(1)} x ${Math.round((1 - ev.parts.toolShare) * 100)}%`}</dd></div>
            <div><dt className="text-ink-2">Age for class</dt><dd className="font-semibold">{ev.parts.agePoints >= 0 ? '+' : ''}{ev.parts.agePoints.toFixed(1)} ({p.ageEstimated ? 'age unknown' : `${Math.abs(t.ageDelta).toFixed(1)} years ${t.ageDelta >= 0 ? 'young' : 'old'}`})</dd></div>
            <div><dt className="text-ink-2">Position premium</dt><dd className="font-semibold">{ev.parts.premium >= 0 ? '+' : ''}{ev.parts.premium.toFixed(1)}</dd></div>
          </dl>
          <p className="mt-3 text-[13px] text-ink-2">{Math.round(ev.debutRate * 100)}% of signed players with this talent grade and background ({demographic(p).replace('College', 'college')}) reached the majors in the 1996 to 2011 drafts.</p>
        </Section>}

        {p.arsenal && (
          <Section title="Pitch arsenal">
            <div className="grid gap-4 lg:grid-cols-[1fr_1.15fr]">
              <MovementChart arsenal={p.arsenal} />
              <div className="overflow-x-auto">
                <table className="w-full min-w-[440px]">
                  <thead><tr className="border-b border-line">{['Pitch', 'Use', 'Velo', 'Spin', 'IVB', 'HB', 'Whiff', 'Now / future'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
                  <tbody>{p.arsenal.map((x) => (
                    <tr key={x.type} className="border-b border-line last:border-0 text-[13px]">
                      <td className="td font-semibold">{x.type}</td><td className="td">{x.usage}%</td><td className="td">{x.velo.toFixed(1)}</td><td className="td">{x.spin}</td><td className="td">{x.ivb.toFixed(1)}</td><td className="td">{x.hb.toFixed(1)}</td><td className="td">{x.whiff}%</td>
                      <td className="td whitespace-nowrap"><GradeBadge grade={x.present} size="sm" /> <GradeBadge grade={x.future} size="sm" /></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </div>
          </Section>
        )}

        {Object.keys(p.tracking).length > 0 && (
          <Section title={p.kind === 'hitter' ? 'Swing, contact and athletic data' : 'Pitch and release data'}>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4 lg:grid-cols-6">
              {Object.keys(METRICS).filter((k) => p.tracking[k] != null).map((k) => <div key={k}><dt className="text-xs text-ink-2">{METRICS[k].label}</dt><dd className="font-semibold tabular-nums">{metric(k, p.tracking[k])}</dd></div>)}
            </dl>
          </Section>
        )}

        <Section title="Comps and outcomes" help="comps">
          {comps ? (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                {comps.outcomes.map((o) => (
                  <div key={o.label} className="rounded-lg bg-raised p-3">
                    <p className="text-xs text-ink-2">{o.label}, {ordinal(o.percentile)} percentile</p>
                    <p className="mt-1.5 flex items-center gap-2"><GradeBadge grade={o.grade} /><b>{o.comp.name}</b></p>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-[13px] text-ink-2">Most similar tool shapes: {comps.comps.slice(0, 5).map((x) => `${x.player.name} (${Math.round(Math.max(0, x.similarity) * 100)}%)`).join(', ')}.</p>
              {twins.length > 0 && <p className="mt-1.5 text-[13px] text-ink-2">Closest 2026 MLB fastballs by measured velocity, shape and release: {twins.map(({ v, sim }) => `${v.name} (${Math.round(sim * 100)}%)`).join(', ')}.</p>}
            </>
          ) : <p className="text-sm text-ink-2">Comps need at least five graded tools.</p>}
        </Section>

        <div className="grid gap-4 lg:grid-cols-2">
          <Section title="Evaluator grades" aside={row.dissent ? <DissentTag spread={row.spread} /> : undefined}>
            <ul className="space-y-2">
              {(['analytics', 'scout', 'crosschecker', 'mine'] as Exclude<Lens, 'consensus'>[]).map((l) => (
                <li key={l} className="flex items-center gap-3 text-[13px]">
                  <span className="flex-1">{LENS_LABEL[l]}</span>
                  {l === 'mine' ? (
                    <select className="field h-8" aria-label="My FV grade" value={s.myGrades[p.id] ?? ''} onChange={(e) => s.set((o) => {
                      const { [p.id]: _, ...rest } = o.myGrades;
                      return { myGrades: e.target.value ? { ...rest, [p.id]: Number(e.target.value) } : rest };
                    })}>
                      <option value="">Not graded</option>{Array.from({ length: 13 }, (_, i) => 80 - i * 5).map((g) => <option key={g}>{g}</option>)}
                    </select>
                  ) : row.views[l] != null ? <GradeBadge grade={row.views[l]} size="sm" /> : <span className="text-xs text-ink-3">No grade</span>}
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-ink-3">A gap of 10 or more points puts the player in the Needs review list.</p>
          </Section>

          <Section title="Durability and workload" aside={ev.durability != null ? <GradeBadge grade={ev.durability} size="sm" label="Durability" /> : undefined}>
            {p.medical ? (
              <dl className="grid grid-cols-2 gap-3 text-[13px]">
                <div><dt className="text-ink-2">{p.kind === 'pitcher' ? 'Arm effort' : 'Effort'}</dt><dd className="font-semibold">{p.medical.effort} of 8</dd></div>
                <div><dt className="text-ink-2">Velocity change, past year</dt><dd className="font-semibold">{p.medical.veloDelta ? `+${p.medical.veloDelta} mph${p.medical.veloDelta > 2 ? ', a spike' : ''}` : 'Nothing unusual'}</dd></div>
                <div><dt className="text-ink-2">Last pitch counts</dt><dd className="font-semibold">{p.medical.pitchCounts?.join(', ') ?? 'Not tracked'}</dd></div>
                <div><dt className="text-ink-2">Injuries</dt><dd className="font-semibold">{p.medical.injuries.length ? p.medical.injuries.map((i) => `${i.what} (${i.year})`).join('; ') : 'None reported'}</dd></div>
              </dl>
            ) : <p className="text-sm text-ink-2">No medical information on file.</p>}
          </Section>

          <Section title="Signability" help="warroom">
            {p.askMultiplier ? (
              <div className="space-y-2 text-[13px]">
                <p className="flex items-center gap-2"><b className="text-lg">{money(ask)}</b><Tag tone={SIGN_TONE[signability(c)]}>{signability(c)}</Tag></p>
                <p className="text-ink-2">Industry has this player going around pick {industryPick(c)}. {leverage(p)}.</p>
              </div>
            ) : <p className="text-sm text-ink-2">No bonus expectation yet{p.draftYear > 2027 ? '. That comes closer to the draft' : ''}. {leverage(p)}.</p>}
          </Section>

          <Section title="Notes">
            {p.report && <p className="mb-2 text-sm">{p.report}</p>}
            {p.makeup && <p className="mb-2 text-sm text-ink-2"><b className="text-ink">Makeup:</b> {p.makeup}</p>}
            <textarea className="field h-20 w-full py-2" placeholder="Add your own notes. They are saved in this browser." aria-label="My notes" value={s.notes[p.id] ?? ''} onChange={(e) => s.set((o) => ({ notes: { ...o.notes, [p.id]: e.target.value } }))} />
          </Section>
        </div>
        <p className="text-xs text-ink-3">{LEVEL_LABEL[p.level]} player, {p.draftYear} draft class.</p>
      </div>
    </Modal>
  );
}

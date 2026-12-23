import { Check, Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { HelpButton, LevelPill, Meter, Section, Tag } from '../components/ui.tsx';
import { DRAFT_MODEL, type DraftModel, type DraftTest } from '../data/sources.ts';
import { chance, percent, roundLabel, schoolLine, stat, STAT_LABEL, VERDICT } from '../format.ts';
import { POSITION_LABEL, POSITIONS } from '../models/archetypeEngine.ts';
import { useStore } from '../state/store.tsx';
import type { DraftOutlook, Prospect, Verdict } from '../types.ts';

const PAGE = 100;
const VERDICTS: Verdict[] = ['likely', 'bubble', 'unlikely'];
type Drafted = Prospect & { draft: DraftOutlook };

export function VerdictTag({ verdict }: { verdict: Verdict }) {
  return <Tag tone={VERDICT[verdict].tone}>{VERDICT[verdict].label}</Tag>;
}

function BarChips({ d }: { d: DraftOutlook }) {
  if (!d.bars.length) {
    const lists = d.lists?.length ?? 0;
    return (
      <span className="text-xs text-ink-2">
        {d.basis === 'event' ? 'Picked for the All-American Game' : d.rank ? <><b className="text-ink">No. {d.rank}</b> high school prospect</> : 'Not in the high school top 100'}
        {lists > 1 && `, on ${lists} lists`}
      </span>
    );
  }
  return (
    <ul className="flex flex-wrap gap-1">
      {d.bars.map((b) => (
        <li key={b.stat} title={`${STAT_LABEL[b.stat]}: draft bar ${stat(b.stat, b.bar)}, typical pick ${stat(b.stat, b.typical)}`}
          className="inline-flex items-center gap-1 rounded-md bg-raised px-1.5 py-0.5 text-xs whitespace-nowrap">
          {b.clears ? <Check size={12} className="text-good" aria-label="Clears the bar" /> : <X size={12} className="text-bad" aria-label="Below the bar" />}
          <span className="text-ink-2">{STAT_LABEL[b.stat]}</span><b>{stat(b.stat, b.value)}</b>
        </li>
      ))}
    </ul>
  );
}

export function DraftOdds() {
  const m = DRAFT_MODEL;
  const [tab, setTab] = useState<'board' | 'check'>('board');
  if (!m) return <p className="card p-6 text-sm text-ink-2">No draft model yet. Run <code>python -m data_pipeline.export_to_app --only prospects</code> to build it.</p>;
  const last = m.tests.at(-1)!;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Draft">
        <button type="button" aria-pressed={tab === 'board'} className={`btn ${tab === 'board' ? 'btn-primary' : ''}`} onClick={() => setTab('board')}>{m.draft} prospects</button>
        <button type="button" aria-pressed={tab === 'check'} className={`btn ${tab === 'check' ? 'btn-primary' : ''}`} onClick={() => setTab('check')}>Check against {last.draft}</button>
      </div>
      {tab === 'board' ? <Board m={m} /> : <LookBack m={m} />}
    </div>
  );
}

function Board({ m }: { m: DraftModel }) {
  const s = useStore();
  const [q, setQ] = useState('');
  const [position, setPosition] = useState('');
  const [level, setLevel] = useState('');
  const [verdict, setVerdict] = useState<Verdict | ''>('');
  const [limit, setLimit] = useState(PAGE);

  const all = useMemo(() => s.rows.map((r) => r.p).filter((p): p is Drafted => !!p.draft).sort((a, b) => b.draft.chance - a.draft.chance), [s.rows]);
  const rank = useMemo(() => new Map(all.map((p, i) => [p.id, i + 1])), [all]);
  const text = q.trim().toLowerCase();
  const matching = all.filter((p) =>
    (!text || `${p.name} ${p.school} ${p.conference ?? ''} ${p.state ?? ''}`.toLowerCase().includes(text)) &&
    (!position || (position === 'hitter' || position === 'pitcher' ? p.kind === position : p.position === position)) &&
    (!level || p.level === level));
  const shown = matching.filter((p) => !verdict || p.draft.verdict === verdict);

  if (!all.length) return <p className="card p-6 text-sm text-ink-2">Draft odds cover the {m.draft} prospects. Pick that player pool at the top to see them.</p>;
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-3">
        {VERDICTS.map((v) => (
          <button key={v} type="button" aria-pressed={verdict === v} onClick={() => { setVerdict(verdict === v ? '' : v); setLimit(PAGE); }}
            className={`card p-3 text-left hover:bg-raised ${verdict === v ? 'outline-2 outline-accent' : ''}`}>
            <span className="flex items-center gap-2"><b className="text-2xl tabular-nums">{matching.filter((p) => p.draft.verdict === v).length}</b><VerdictTag verdict={v} /></span>
            <span className="mt-0.5 block text-xs text-ink-2">{v === 'likely' ? `${percent(m.cutoffs.likely)} chance or better` : v === 'bubble' ? `${percent(m.cutoffs.bubble)} to ${percent(m.cutoffs.likely)}` : `Under ${percent(m.cutoffs.bubble)}`}</span>
          </button>
        ))}
      </div>
      <div className="card flex flex-wrap items-center gap-2.5 p-3">
        <span className="relative min-w-52 flex-1"><Search size={14} className="absolute top-2.5 left-2.5 text-ink-3" />
          <input className="field w-full pl-8" aria-label="Search players" placeholder="Player, school, conference" value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} /></span>
        <select className="field" aria-label="Position" value={position} onChange={(e) => { setPosition(e.target.value); setLimit(PAGE); }}>
          <option value="">All positions</option><option value="hitter">All hitters</option><option value="pitcher">All pitchers</option>
          {POSITIONS.filter((p) => p !== 'SWG').map((p) => <option key={p} value={p}>{POSITION_LABEL[p]}</option>)}
        </select>
        <select className="field" aria-label="Level" value={level} onChange={(e) => { setLevel(e.target.value); setLimit(PAGE); }}>
          <option value="">All levels</option><option value="NCAA_D1">College</option><option value="HS_PREP">High school</option>
        </select>
        <p className="text-[13px] text-ink-2" aria-live="polite">{shown.length} of {all.length} prospects</p>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[900px] border-collapse">
          <thead className="border-b border-line bg-raised"><tr>
            <th className="th">Rank</th><th className="th">Player</th><th className="th">Pos</th>
            <th className="th"><span className="inline-flex items-center gap-0.5">Draft chance<HelpButton topic="odds" label="About draft chance" /></span></th>
            <th className="th">Verdict</th><th className="th">Top 10 rounds</th><th className="th">{m.season} stats against the draft bar, or scouting rank</th>
          </tr></thead>
          <tbody>{shown.slice(0, limit).map((p) => (
            <tr key={p.id} className="cursor-pointer border-b border-line last:border-0 hover:bg-raised" onClick={() => s.open(p.id)}>
              <td className="td text-base font-bold">{rank.get(p.id)}</td>
              <td className="td">
                <button type="button" className="text-left font-semibold hover:text-accent" onClick={(e) => { e.stopPropagation(); s.open(p.id); }}>{p.name}</button>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5"><LevelPill level={p.level} /><span className="text-xs text-ink-2">{schoolLine(p)}</span></div>
              </td>
              <td className="td font-semibold">{p.position}</td>
              <td className="td"><div className="flex w-36 items-center gap-2"><b className="w-9 text-right tabular-nums">{chance(p.draft.chance)}</b><Meter value={p.draft.chance} max={1} label={`${chance(p.draft.chance)} chance of being drafted`} /></div></td>
              <td className="td"><VerdictTag verdict={p.draft.verdict} /></td>
              <td className="td tabular-nums">{p.draft.topTen == null ? <span className="text-ink-3">-</span> : chance(p.draft.topTen)}</td>
              <td className="td"><BarChips d={p.draft} /></td>
            </tr>
          ))}</tbody>
        </table>
        {!shown.length && <p className="p-6 text-center text-sm text-ink-2">No prospects match these filters.</p>}
      </div>
      {shown.length > limit && <button type="button" className="btn mx-auto flex" onClick={() => setLimit(limit + PAGE)}>Show {Math.min(PAGE, shown.length - limit)} more</button>}
    </>
  );
}

function LookBack({ m }: { m: DraftModel }) {
  const t: DraftTest = m.tests.at(-1)!;
  const [limit, setLimit] = useState(50);
  return (
    <>
      <Section title={`How the ${t.draft} draft would have gone`} help="odds">
        <p className="max-w-prose text-sm text-ink-2">For this check the model learned from the {t.trainedOn.join(' and ')} draft, then scored players on their {t.draft - (m.draft - m.season)} stats. It never saw who was picked in {t.draft}.</p>
        <dl className="mt-3 grid gap-3 sm:grid-cols-3">
          {VERDICTS.map((v) => <div key={v} className="rounded-lg bg-raised p-3"><dt><VerdictTag verdict={v} /></dt><dd className="mt-1.5 text-sm"><b className="text-xl">{percent(t.verdicts[v].drafted / t.verdicts[v].n)}</b> were drafted<br /><span className="text-xs text-ink-2">{t.verdicts[v].drafted} of {t.verdicts[v].n.toLocaleString()}</span></dd></div>)}
        </dl>
        <table className="mt-4 w-full max-w-xl text-[13px]">
          <caption className="mb-1 text-left text-xs text-ink-2">Predicted chance against what happened</caption>
          <thead><tr className="border-b border-line"><th className="th pl-0">Predicted range</th><th className="th">Players</th><th className="th">Average predicted</th><th className="th">Actually drafted</th></tr></thead>
          <tbody>{t.calibration.map((c) => <tr key={c.from} className="border-b border-line last:border-0"><td className="td pl-0">{percent(c.from)} to {percent(c.to)}</td><td className="td">{c.n.toLocaleString()}</td><td className="td">{percent(c.said)}</td><td className="td font-semibold">{percent(c.happened)}</td></tr>)}</tbody>
        </table>
      </Section>
      <HighSchoolCheck m={m} />
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[620px]">
          <thead className="border-b border-line bg-raised"><tr>{['Rank', 'Player', 'Pos', 'Predicted chance', 'What happened'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody>{m.lookback.slice(0, limit).map((p, i) => (
            <tr key={`${p.name}${p.school}`} className="border-b border-line last:border-0">
              <td className="td font-bold">{i + 1}</td><td className="td"><b className="font-semibold">{p.name}</b> <span className="text-xs text-ink-2">{p.school}</span></td><td className="td font-semibold">{p.position}</td>
              <td className="td tabular-nums">{chance(p.chance)}</td><td className="td">{p.round ? <Tag tone="good"><Check size={12} />{roundLabel(p.round)}</Tag> : <Tag><X size={12} />Not drafted</Tag>}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      {m.lookback.length > limit && <button type="button" className="btn mx-auto flex" onClick={() => setLimit(limit + 50)}>Show 50 more</button>}
    </>
  );
}

function HighSchoolCheck({ m }: { m: DraftModel }) {
  const hs = m.highSchool;
  if (hs.basis !== 'rank') return null;
  const total = (v: Verdict, k: 'n' | 'drafted') => hs.tests.reduce((sum, t) => sum + t.verdicts[v][k], 0);
  return (
    <Section title="What a high school ranking has been worth" help="odds">
      <p className="max-w-prose text-sm text-ink-2">How players on the same writer's fall ranking did in the {hs.drafts.join(' and ')} drafts. When each draft was predicted from the other one, {total('likely', 'drafted')} of {total('likely', 'n')} players marked likely were picked, {total('bubble', 'drafted')} of {total('bubble', 'n')} on the bubble, and {total('unlikely', 'drafted')} of {total('unlikely', 'n')} marked probably not.</p>
      <table className="mt-3 w-full max-w-xl text-[13px]">
        <thead><tr className="border-b border-line"><th className="th pl-0">Fall rank</th><th className="th">Players</th><th className="th">Drafted</th><th className="th">Share</th></tr></thead>
        <tbody>
          {hs.bands.map((b) => <tr key={b.from} className="border-b border-line"><td className="td pl-0">{b.from} to {b.to}</td><td className="td">{b.n}</td><td className="td">{b.drafted}</td><td className="td font-semibold">{percent(b.drafted / b.n)}</td></tr>)}
          <tr><td className="td pl-0">Showcase only, not ranked</td><td className="td">{hs.unranked.n}</td><td className="td">{hs.unranked.drafted}</td><td className="td font-semibold">{percent(hs.unranked.drafted / hs.unranked.n)}</td></tr>
        </tbody>
      </table>
    </Section>
  );
}

function PrepEvidence({ d }: { d: DraftOutlook }) {
  const hs = DRAFT_MODEL?.highSchool;
  const band = hs?.basis === 'rank' ? hs.bands.find((b) => d.rank && d.rank >= b.from && d.rank <= b.to) : undefined;
  const { hitting: h, pitching: p } = d.showcase ?? {};
  return (
    <div className="mt-3 space-y-4 text-sm">
      <p className="max-w-prose text-ink-2">
        {hs?.basis === 'event' && <>There is no free high school stats feed, so this is a group rate and not a read on this player. {hs.drafted} of {hs.n} past High School All-American Game players were drafted the next summer.</>}
        {hs?.basis === 'rank' && d.rank && <>This comes from scouting rank, not stats. No. {d.rank} on the {hs.ranking}.{band && ` In the ${hs.drafts.join(' and ')} drafts, ${band.drafted} of ${band.n} players ranked ${band.from} to ${band.to} the fall before were picked.`}</>}
        {hs?.basis === 'rank' && !d.rank && <>This is a group rate and not a read on this player. {hs.unranked.drafted} of {hs.unranked.n} past showcase players who missed the same ranking were drafted. Most of that group played in a Canadian showcase, so the number may be low for someone picked for bigger events.</>}
      </p>
      {!!d.lists?.length && (
        <div>
          <h4 className="mb-1 text-xs text-ink-2">Where this player is listed</h4>
          <ul className="space-y-1 text-[13px]">{d.lists.map((l) => (
            <li key={l.label}>{l.url ? <a className="text-accent underline" href={l.url} target="_blank" rel="noreferrer">{l.label}</a> : l.label}{l.rank && <b> No. {l.rank}</b>}</li>
          ))}</ul>
        </div>
      )}
      {d.tools && (
        <div>
          <h4 className="mb-1 text-xs text-ink-2">Scouting grades (20 to 80) by <a className="text-accent underline" href={d.tools.url} target="_blank" rel="noreferrer">{d.tools.by.replace(/ top \d+$/, '')}</a>. Not used in the chance.</h4>
          <ul className="flex flex-wrap gap-1.5">{Object.entries(d.tools.grades).map(([k, v]) => <li key={k} className="rounded-md bg-raised px-2 py-1 text-[13px]"><span className="text-ink-2">{k}</span> <b>{v}</b></li>)}</ul>
        </div>
      )}
      {(h || p) && (
        <div>
          <h4 className="mb-1 text-xs text-ink-2">{DRAFT_MODEL?.season} stats from showcases MLB scored. Too few to judge by.</h4>
          {h && <p className="text-[13px]">Batting: {h.h} for {h.ab}, {h.hr} HR, {h.bb} BB, {h.so} SO in {h.pa} plate appearances</p>}
          {p && <p className="text-[13px]">Pitching: {Math.floor(p.outs / 3)}.{p.outs % 3} innings, {p.h} H, {p.er} ER, {p.bb} BB, {p.so} SO</p>}
        </div>
      )}
    </div>
  );
}

/** Drawer section: the verdict, each stat against past picks, and what moved the number. */
export function DraftOutlookSection({ p }: { p: Drafted }) {
  const d = p.draft;
  const cleared = d.bars.filter((b) => b.clears).length;
  const top = Math.max(...d.why.map((w) => Math.abs(w.effect)), 0.01);
  return (
    <Section title={`${p.draftYear} draft outlook`} help="odds" aside={<VerdictTag verdict={d.verdict} />}>
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
        <p><b className="text-3xl tabular-nums">{chance(d.chance)}</b> <span className="text-[13px] text-ink-2">chance of being drafted</span></p>
        {d.topTen != null && <p className="text-[13px] text-ink-2"><b className="text-ink">{chance(d.topTen)}</b> in the first 10 rounds</p>}
        {d.lastPick && <p className="text-[13px] text-ink-2">Picked in {d.lastPick.year} ({roundLabel(d.lastPick.round)}) and did not sign</p>}
      </div>
      {d.basis !== 'stats' ? <PrepEvidence d={d} /> : (
        <div className="mt-4 grid gap-5 lg:grid-cols-2">
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <caption className="mb-1 text-left text-xs text-ink-2">Clears {cleared} of {d.bars.length} bars. Three in four drafted players beat each bar.</caption>
              <thead><tr className="border-b border-line">{['Stat', 'Player', 'Draft bar', 'Typical pick', ''].map((h, i) => <th key={i} className="th first:pl-0">{h}</th>)}</tr></thead>
              <tbody>{d.bars.map((b) => <tr key={b.stat} className="border-b border-line last:border-0"><td className="td pl-0">{STAT_LABEL[b.stat]}</td><td className="td font-semibold">{stat(b.stat, b.value)}</td><td className="td">{stat(b.stat, b.bar)}</td><td className="td">{stat(b.stat, b.typical)}</td><td className="td">{b.clears ? <Tag tone="good"><Check size={12} />Clears</Tag> : <Tag tone="bad"><X size={12} />Below</Tag>}</td></tr>)}</tbody>
            </table>
          </div>
          <div>
            <p className="mb-2 text-xs text-ink-2">What moves the chance, compared with an average eligible player</p>
            <ul className="space-y-1.5">{d.why.map((w) => (
              <li key={w.label} className="grid grid-cols-[8.5rem_1fr_3.5rem] items-center gap-2 text-[13px]">
                <span>{w.label}</span>
                <span className="relative h-2.5" aria-hidden><span className="absolute inset-y-0 left-1/2 w-px bg-line-strong" />
                  <span className="absolute inset-y-0" style={{ width: `${(Math.abs(w.effect) / top) * 50}%`, ...(w.effect > 0 ? { left: '50%', borderRadius: '0 4px 4px 0', background: 'var(--s1)' } : { right: '50%', borderRadius: '4px 0 0 4px', background: 'var(--s2)' }) }} /></span>
                <span className="text-xs text-ink-2">{w.effect > 0 ? 'Raises' : 'Lowers'}</span>
              </li>
            ))}</ul>
          </div>
        </div>
      )}
    </Section>
  );
}

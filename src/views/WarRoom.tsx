import { ArrowLeft, ArrowRight, Lock, Wand2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { GradeBadge, HelpButton, Meter, Section, SIGN_TONE, Tag } from '../components/ui.tsx';
import { TEAMS } from '../data/sources.ts';
import { DRAFT_ORDER, NEED_GROUPS, picksFor, type NeedGroup, type Team } from '../data/teams.ts';
import { money, ordinal } from '../format.ts';
import { ARCHETYPES, POSITION_LABEL } from '../models/archetypeEngine.ts';
import {
  askingPrice, fillerBonus, findPairings, industryPick, isAvailable, leverage, mockFirstRound, needFor, optimizePool, POOL_OVERAGE, poolFor, signability,
  summarizePool, teamValue, type Assignment, type Candidate,
} from '../models/warRoom.ts';
import { useStore } from '../state/store.tsx';

const DIVISIONS = ['AL East', 'AL Central', 'AL West', 'NL East', 'NL Central', 'NL West'];
const DRAFT_YEAR = 2027;
const topNeeds = (t: Team, n = 3) => [...NEED_GROUPS].sort((a, b) => t.needs[b] - t.needs[a]).slice(0, n);
const needTone = (v: number) => (v >= 62 ? 'warn' : v >= 48 ? 'plain' : 'good');

/** The archetype that best answers a positional hole. */
function archetypeFor(g: NeedGroup, t: Team) {
  const options = ARCHETYPES.filter((a) => a.positions.includes(g));
  // Clubs with two pitching holes get different arm types for each.
  return g === 'SP' && t.needs.RP > 60 ? options.find((a) => a.id === 'frontline-sp')! : options[g === 'RP' ? options.length - 1 : 0];
}

export function WarRoom() {
  const s = useStore();
  const [abbr, setAbbr] = useState<string | null>(null);
  const [division, setDivision] = useState('');
  const board = useMemo<Candidate[]>(() => s.rows.filter((r) => r.graded && r.p.draftYear === DRAFT_YEAR).map((r, i) => ({ p: r.p, ev: r.ev, rank: i + 1 })), [s.rows]);
  const mock = useMemo(() => mockFirstRound(TEAMS, DRAFT_ORDER.slice(0, 30), board, s.riskAdjusted), [board, s.riskAdjusted]);
  const team = TEAMS.find((t) => t.abbr === abbr);
  if (team) return <TeamRoom key={team.abbr} team={team} board={board} onBack={() => setAbbr(null)} />;

  const remaining = (t: Team) => {
    const picks = picksFor(t.abbr);
    const signed = Object.entries(s.draft[t.abbr] ?? {}).flatMap(([pick, id]) => (picks.some((p) => p.overall === Number(pick)) ? board.filter((c) => c.p.id === id) : []));
    return poolFor(picks) - signed.reduce((sum, c) => sum + askingPrice(c), 0);
  };
  const teams = TEAMS.filter((t) => !division || t.division === division).sort((a, b) => a.draftSlot - b.draftSlot);

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center gap-3 p-3">
        <label className="flex items-center gap-2 text-[13px] text-ink-2">Division
          <select className="field" value={division} onChange={(e) => setDivision(e.target.value)}><option value="">All 30 clubs</option>{DIVISIONS.map((d) => <option key={d}>{d}</option>)}</select>
        </label>
        <p className="max-w-3xl text-[13px] text-ink-2 max-sm:order-last max-sm:w-full sm:flex-1">Draft order is Baseball America's 21 December projection, since the 2027 lottery has not been held. Money uses 2026 slot values. Open a club to build its draft.</p>
        <HelpButton topic="warroom" label="How the war room works" />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {teams.map((t) => {
          const m = mock.find((x) => x.team.abbr === t.abbr);
          return (
            <button key={t.abbr} type="button" onClick={() => { setAbbr(t.abbr); scrollTo(0, 0); }} className="card overflow-hidden text-left hover:border-accent">
              <div className="flex items-center gap-2 px-3 pt-3">
                <span className="size-3 shrink-0 rounded-full" style={{ background: t.color }} aria-hidden />
                <b className="truncate text-sm">{t.name}</b>
              </div>
              <dl className="grid grid-cols-3 gap-2 px-3 py-2.5 text-xs text-ink-2">
                <div><dt>First pick</dt><dd className="text-sm font-bold text-ink">{t.draftSlot}</dd></div>
                <div><dt>Farm rank</dt><dd className="text-sm font-bold text-ink">{t.farmRank}</dd></div>
                <div><dt>Pool left</dt><dd className="text-sm font-bold text-ink">{money(remaining(t))}</dd></div>
              </dl>
              <div className="flex flex-wrap gap-1 px-3 pb-2.5">{topNeeds(t).map((g) => <Tag key={g} tone={needTone(t.needs[g])}>{g} {t.needs[g]}</Tag>)}</div>
              <p className="truncate border-t border-line bg-raised px-3 py-2 text-xs text-ink-2">{m ? <>Mock: <b className="text-ink">{m.candidate.p.name}</b>, {m.candidate.p.position}</> : 'No first-round target'}</p>
            </button>
          );
        })}
      </div>

      <Section title="First-round mock">
        {mock.length < 30 && <p className="mb-2 text-[13px] text-ink-2">The current board has {mock.length} players in the {DRAFT_YEAR} class, so the mock stops there.</p>}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px]">
            <thead><tr className="border-b border-line">{['Pick', 'Club', 'Player', 'FV', 'Need', 'Slot', 'Price', 'Why'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody>{mock.map((m) => (
              <tr key={m.pick.overall} className="border-b border-line text-[13px] last:border-0">
                <td className="td font-bold">{m.pick.overall}</td>
                <td className="td whitespace-nowrap"><span className="mr-2 inline-block size-2.5 rounded-full" style={{ background: m.team.color }} />{m.team.abbr}</td>
                <td className="td"><button type="button" className="font-semibold hover:text-accent" onClick={() => s.open(m.candidate.p.id)}>{m.candidate.p.name}</button> <span className="text-ink-2">{m.candidate.p.position}, {m.candidate.p.school}</span></td>
                <td className="td"><GradeBadge grade={s.riskAdjusted ? m.candidate.ev.riskAdjustedFv : m.candidate.ev.fv} size="sm" /></td>
                <td className="td">{m.fit}</td><td className="td">{money(m.pick.slot)}</td>
                <td className="td whitespace-nowrap">{m.candidate.p.askMultiplier ? <>{money(askingPrice(m.candidate))} <Tag tone={SIGN_TONE[signability(m.candidate, m.pick.slot)]}>{signability(m.candidate, m.pick.slot)}</Tag></> : <span className="text-ink-3">Not set</span>}</td>
                <td className="td text-ink-2">{m.reason}</td>
              </tr>))}</tbody>
          </table>
        </div>
      </Section>
    </div>
  );
}

function TeamRoom({ team, board, onBack }: { team: Team; board: Candidate[]; onBack: () => void }) {
  const s = useStore();
  const [auto, setAuto] = useState(true);
  const [useOverage, setUseOverage] = useState(true);
  const picks = useMemo(() => picksFor(team.abbr), [team.abbr]);
  const takenElsewhere = useMemo(() => new Set(Object.entries(s.draft).flatMap(([a, d]) => (a === team.abbr ? [] : Object.values(d)))), [s.draft, team.abbr]);
  const available = useMemo(() => board.filter((c) => !takenElsewhere.has(c.p.id)), [board, takenElsewhere]);
  const locked = useMemo(() => Object.fromEntries(Object.entries(s.draft[team.abbr] ?? {}).filter(([, id]) => available.some((c) => c.p.id === id))), [s.draft, team.abbr, available]);
  const plan = useMemo<Assignment[]>(() => auto
    ? optimizePool(team, picks, available, { riskAdjusted: s.riskAdjusted, useOverage, locked })
    : picks.map((pick) => {
      const candidate = available.find((c) => c.p.id === locked[pick.overall]) ?? null;
      return { pick, candidate, bonus: candidate ? askingPrice(candidate) : 0 };
    }), [auto, team, picks, available, s.riskAdjusted, useOverage, locked]);
  const pool = summarizePool(poolFor(picks), plan.map((a) => a.bonus));
  const pairs = findPairings(plan);
  const lockedIds = new Set(Object.values(locked));
  const setPick = (overall: number, id: string) => s.set((o) => {
    const { [overall]: _, ...rest } = o.draft[team.abbr] ?? {};
    return { draft: { ...o.draft, [team.abbr]: id ? { ...rest, [overall]: id } : rest } };
  });
  const first = picks[0];
  const targets = available.filter((c) => isAvailable(c, first.overall) || industryPick(c) >= first.overall).map((c) => ({ c, v: teamValue(team, c, s.riskAdjusted) })).sort((a, b) => b.v - a.v).slice(0, 6);
  const status = { ok: { tone: 'good', text: 'Under the pool' }, taxed: { tone: 'warn', text: `Over by ${money(pool.overage)}, ${money(pool.tax)} tax` }, penalty: { tone: 'bad', text: 'More than 5% over. This costs future picks' } }[pool.status] as { tone: 'good' | 'warn' | 'bad'; text: string };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn" onClick={onBack}><ArrowLeft size={15} />All clubs</button>
        <span className="size-4 rounded-full" style={{ background: team.color }} aria-hidden />
        <h2 className="text-xl font-bold">{team.name}</h2>
        <span className="text-[13px] text-ink-2">{team.division}, farm system ranked {ordinal(team.farmRank)}, picks {ordinal(team.draftSlot)}</span>
        {team.cbtPenaltyRisk && <Tag tone="warn" title="Expected to exceed the second luxury-tax threshold. Not applied to the picks below.">First pick may drop 10 spots (luxury tax)</Tag>}
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          <Section title="Bonus pool plan" help="warroom" aside={
            <div className="flex flex-wrap items-center gap-4 text-[13px]">
              <label className="flex items-center gap-1.5"><input type="checkbox" className="size-4 accent-(--accent)" checked={auto} onChange={(e) => setAuto(e.target.checked)} /><Wand2 size={14} />Optimize open picks</label>
              <label className={`flex items-center gap-1.5 ${auto ? '' : 'opacity-45'}`}><input type="checkbox" className="size-4 accent-(--accent)" checked={useOverage} disabled={!auto} onChange={(e) => setUseOverage(e.target.checked)} />Spend the 5% overage</label>
            </div>
          }>
            <dl className="mb-3 grid grid-cols-2 gap-3 text-[13px] sm:grid-cols-4">
              <div><dt className="text-ink-2">Projected pool</dt><dd className="text-lg font-bold">{money(pool.pool)}</dd></div>
              <div><dt className="text-ink-2">Planned bonuses</dt><dd className="text-lg font-bold">{money(pool.committed)}</dd></div>
              <div><dt className="text-ink-2">Remaining</dt><dd className="text-lg font-bold">{money(pool.remaining)}</dd></div>
              <div><dt className="mb-1 text-ink-2">Status</dt><dd><Tag tone={status.tone}>{status.text}</Tag></dd></div>
            </dl>
            <Meter value={pool.committed} max={pool.pool * (1 + POOL_OVERAGE)} color={pool.status === 'ok' ? 'var(--s1)' : pool.status === 'taxed' ? 'var(--warn)' : 'var(--bad)'} label={`${Math.round((pool.committed / pool.pool) * 100)}% of the pool planned`} />
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[680px]">
                <thead><tr className="border-b border-line">{['Rd', 'Pick', 'Slot', 'Player', 'FV', 'Bonus', 'vs. slot'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
                <tbody>{plan.map(({ pick, candidate, bonus }) => {
                  const mine = locked[pick.overall];
                  const diff = bonus - pick.slot;
                  const options = available.filter((c) => c.p.id === mine || (!lockedIds.has(c.p.id) && isAvailable(c, pick.overall)));
                  return (
                    <tr key={pick.overall} className="border-b border-line text-[13px] last:border-0">
                      <td className="td">{pick.round}</td><td className="td font-bold">{pick.overall}</td><td className="td">{money(pick.slot)}</td>
                      <td className="td">
                        <span className="flex items-center gap-1.5">
                          <select className="field h-8 w-full max-w-72" aria-label={`Player for pick ${pick.overall}`} value={mine ?? ''} onChange={(e) => setPick(pick.overall, e.target.value)}>
                            <option value="">{auto ? (candidate ? `Auto: ${candidate.p.name}, ${candidate.p.position}` : 'Auto: college senior to save money') : 'Choose a player'}</option>
                            {options.map((c) => <option key={c.p.id} value={c.p.id}>{c.p.name}, {c.p.position} ({money(askingPrice(c))})</option>)}
                          </select>
                          {mine && <Lock size={13} className="text-accent" aria-label="Locked by you" />}
                        </span>
                      </td>
                      <td className="td">{candidate ? <button type="button" onClick={() => s.open(candidate.p.id)} aria-label={`Open ${candidate.p.name}`}><GradeBadge grade={s.riskAdjusted ? candidate.ev.riskAdjustedFv : candidate.ev.fv} size="sm" /></button> : <span className="text-ink-3">-</span>}</td>
                      <td className="td">{bonus ? money(bonus) : '-'}</td>
                      <td className="td whitespace-nowrap">{candidate ? <Tag tone={SIGN_TONE[signability(candidate, pick.slot)]}>{signability(candidate, pick.slot)} {diff >= 0 ? '+' : ''}{money(diff)}</Tag> : bonus ? <span className="text-ink-2">{money(diff)}</span> : <span className="text-ink-3">Open, {money(fillerBonus(pick))} for a senior</span>}</td>
                    </tr>
                  );
                })}</tbody>
              </table>
            </div>
            {auto && pool.remaining > pool.pool * 0.05 && <p className="mt-3 text-[13px] text-ink-2">{money(pool.remaining)} is unspent because no player still available at these picks adds more value. Lock a pricier player to use it.</p>}
            {Object.keys(locked).length > 0 && <button type="button" className="btn mt-3" onClick={() => s.set((o) => ({ draft: { ...o.draft, [team.abbr]: {} } }))}>Clear my {Object.keys(locked).length === 1 ? 'pick' : `${Object.keys(locked).length} picks`}</button>}
          </Section>

          <Section title="Underslot and overslot pairings">
            {pairs.length ? <ul className="space-y-3">{pairs.map(({ save, spend, saved, extra }) => (
              <li key={spend.pick.overall} className="rounded-lg bg-raised p-3 text-[13px]">
                <p className="flex flex-wrap items-center gap-2 font-semibold">Pick {save.pick.overall}: {save.candidate!.p.name} <Tag tone="good">Saves {money(saved)}</Tag><ArrowRight size={14} className="text-ink-3" />Pick {spend.pick.overall}: {spend.candidate!.p.name} <Tag tone="warn">Costs {money(extra)} extra</Tag></p>
                <p className="mt-1 text-ink-2">{leverage(spend.candidate!.p)}. {saved >= extra ? 'The savings cover it.' : `The savings cover ${Math.round((saved / extra) * 100)}% and the rest comes from other picks.`}</p>
              </li>))}</ul>
              : <p className="text-[13px] text-ink-2">This plan has no high school player above slot paid for by a cheaper college pick. Lock a high school player who costs more than slot to see what would cover it.</p>}
          </Section>
        </div>

        <aside className="space-y-4">
          <Section title="Positional needs">
            <p className="mb-3 text-xs text-ink-2">50 is an average club. Higher is a bigger hole. Half comes from 2026 big-league production and half from farm depth.</p>
            <ul className="space-y-2">{[...NEED_GROUPS].sort((a, b) => team.needs[b] - team.needs[a]).map((g) => (
              <li key={g} className="grid grid-cols-[104px_1fr_28px] items-center gap-2 text-[13px]"><span>{POSITION_LABEL[g]}</span><Meter value={team.needs[g]} label={`${POSITION_LABEL[g]} need ${team.needs[g]}, farm depth ${team.farmDepth[g]}`} /><b className="text-right tabular-nums">{team.needs[g]}</b></li>))}</ul>
          </Section>
          <Section title="Archetype gaps">
            <ul className="space-y-2.5">{topNeeds(team).map((g) => { const a = archetypeFor(g, team); return <li key={g} className="text-[13px]"><b>{g}</b>: {a.label}<br /><span className="text-xs text-ink-2">{a.note}</span></li>; })}</ul>
          </Section>
          <Section title={`Targets for pick ${first.overall}`}>
            <ol>{targets.map(({ c, v }) => (
              <li key={c.p.id} className="flex items-center gap-2 border-b border-line py-1.5 text-[13px] last:border-0">
                <GradeBadge grade={s.riskAdjusted ? c.ev.riskAdjustedFv : c.ev.fv} size="sm" />
                <button type="button" className="min-w-0 flex-1 truncate text-left font-medium hover:text-accent" onClick={() => s.open(c.p.id)}>{c.p.name} <span className="text-ink-3">{c.p.position}</span></button>
                <span className="text-xs text-ink-2" title={`Need ${Math.round(needFor(team, c.p.position))}`}>${v.toFixed(1)}M value</span>
              </li>))}</ol>
            {!targets.length && <p className="text-[13px] text-ink-2">Nobody on this board fits that range.</p>}
          </Section>
          <Section title="Top farm prospects">
            <ul className="space-y-1 text-[13px]">{team.topProspects.map((p) => <li key={p.name} className="flex justify-between"><span>{p.name}</span><span className="text-ink-2">{p.position}</span></li>)}</ul>
            <p className="mt-2 text-xs text-ink-3">MLB Pipeline, August 2026.</p>
          </Section>
        </aside>
      </div>
    </div>
  );
}

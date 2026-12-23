import { Fragment, type ReactNode } from 'react';
import { DRAFT_MODEL, PIPELINE_STEPS, type HighSchoolModel, type StepStatus } from '../data/sources.ts';
import { AMATEUR_SKILL_OFFSET, POSITION_PREMIUM } from '../models/archetypeEngine.ts';
import { DEBUT_COUNTS } from '../models/riskEngine.ts';
import { DISSENT_POINTS, useStore } from '../state/store.tsx';
import type { TierKey } from '../types.ts';
import { Modal } from './Modal.tsx';
import { GradeBadge, Tag } from './ui.tsx';

const TOPICS: Record<string, string> = { odds: 'Draft odds', fv: 'Grades and FV', translation: 'Translation', risk: 'Risk and range', fit: 'Archetype fit', comps: 'Comps', warroom: 'War room', data: 'Data sources' };
const STEP_LABEL: Record<string, string> = { ncaa: 'NCAA D1 baselines', prospects: 'Draft prospects and odds', statcast: 'MLB tracking baselines', teams: 'MLB rosters and needs', draft: 'Draft history', milb: 'MiLB baselines', amateur: 'Amateur CSV imports', discovery: 'Open dataset check' };
const F = ({ children }: { children: ReactNode }) => <pre className="my-3 overflow-x-auto rounded-lg border border-line bg-surface p-3 font-mono text-[12.5px] leading-relaxed">{children}</pre>;
const P = ({ children }: { children: ReactNode }) => <p className="my-2.5 max-w-prose text-sm leading-relaxed">{children}</p>;

function HighSchoolOdds({ hs }: { hs: HighSchoolModel }) {
  if (hs.basis === 'event') return <P><b>High school players</b> have no free stats feed. The board lists those picked for MLB's High School All-American Game and gives them all that group's draft rate, {hs.drafted} of {hs.n}.</P>;
  return <>
    <P><b>High school players</b> have no free stats feed, so they are judged on scouting rank. The board has {hs.onBoard} of them, merged from public rankings, event rosters and the showcases MLB scores. The top 100 get the rate at which players near that rank were picked in the {hs.drafts.join(' and ')} drafts. Everyone else gets the rate for past showcase players who were not ranked, {hs.unranked.drafted} of {hs.unranked.n}.</P>
    <P>Another {hs.noPosition} names are on an event roster that gives no position, so they are left off. Sources: {hs.sources.map((s, i) => <Fragment key={s.label}>{i > 0 && ', '}<a className="text-accent underline" href={s.url} target="_blank" rel="noreferrer">{s.label}</a></Fragment>)}, and MLB.</P>
  </>;
}

function Odds() {
  const m = DRAFT_MODEL;
  if (!m) return <P>Run the prospects step of the pipeline to build the draft model.</P>;
  const t = m.tests.at(-1)!;
  return <>
    <P>The model looks at every eligible Division I player before the {m.learnedFrom.join(' and ')} drafts, and at who was picked. It then asks how much each player eligible for {m.draft} looks like the ones who were.</P>
    <P>It uses the stats from the season before the draft, conference, playing time, position, height, age, class, summer leagues and whether MLB had listed the player for an earlier draft. {m.eligible.toLocaleString()} players were eligible with enough playing time. The {m.onBoard} with at least a {Math.round(m.cutoffs.board * 100)}% chance made this board.</P>
    <P><b>The draft bar</b> is the line three in four drafted players beat, measured separately by position and for Power 4 and other conferences. Missing a bar does not rule a player out. The chance weighs everything together.</P>
    <P><b>How good is it?</b> Tested on the {t.draft} draft without seeing the results, {t.verdicts.likely.drafted} of {t.verdicts.likely.n} players marked likely were picked, and {t.verdicts.unlikely.drafted} of {t.verdicts.unlikely.n.toLocaleString()} marked probably not. The players it could score made up {t.drafted} of the {t.allPicks} picks. The rest came from high school, junior college, lower divisions, or had barely played the year before.</P>
    <HighSchoolOdds hs={m.highSchool} />
    <P><b>Junior college and lower-division players</b> are not on the board, because there are no free stats to judge them by.</P>
    <P>It cannot see velocity, exit velocity, injuries or signing demands. The first-10-rounds number matters because MLB has proposed a 12-round draft.</P>
  </>;
}

export function HowItWorks() {
  const { helpTopic, help, cfg } = useStore();
  const topic = helpTopic && TOPICS[helpTopic] ? helpTopic : 'fv';
  const body: Record<string, ReactNode> = {
    odds: <Odds />,
    fv: <>
      <P>Every tool gets a present and a future grade on the 20-80 scale. 50 is an average big leaguer and each 10 points is one standard deviation.</P>
      <div className="flex flex-wrap gap-3 text-[13px]">{([[75, '70-80 elite'], [60, '60-65 plus'], [50, '50-55 average to above'], [40, '40-45 below average'], [30, '20-35 poor']] as const).map(([g, t]) => <span key={g} className="flex items-center gap-1.5"><GradeBadge grade={g} size="sm" />{t}</span>)}</div>
      <F>{`present = 50 + 10 x (metric - MLB mean) / MLB SD
future  = present + growth per year x years until 26

FV = ${Math.round((1 - cfg.performanceWeight) * 100)}% weighted future tools
   + ${Math.round(cfg.performanceWeight * 100)}% translated performance, on the pro scale
   + half the age points
   + position premium (SS +${POSITION_PREMIUM.SS}, 1B ${POSITION_PREMIUM['1B']}, RP ${POSITION_PREMIUM.RP})`}</F>
      <P>Contact, chase and strike rates come against amateurs, so they are compared with D1 regulars and marked down {AMATEUR_SKILL_OFFSET} points. When tools are missing, their share of FV moves to performance and the range gets wider.</P>
      <P>Tool weights for each position are yours to change in the Scouting Lab. The growth rates, premiums and tracking baselines for amateurs are reasoned estimates, not fitted values.</P>
    </>,
    translation: <>
      <P>A .480 average in high school and a .330 average in the SEC are not the same skill. Translation puts both on one scale, D1-Equivalent (D1E), where 50 is an average Power 4 regular.</P>
      <F>{`z_tier  = (stat - level mean) / level SD
z_stat  = z_tier x sample reliability x spread - (1 - multiplier) x ${cfg.gapScaleSD}
z       = stat share x z_stat + (1 - stat share) x z_tracking
D1E     = Power 4 mean + z x Power 4 SD`}</F>
      <table className="w-full text-[13px]"><thead><tr className="border-b border-line"><th className="th pl-0">Level</th><th className="th">Tier</th><th className="th">Multiplier</th><th className="th">Stat share</th></tr></thead>
        <tbody>{(Object.keys(cfg.tiers) as TierKey[]).map((k) => <tr key={k} className="border-b border-line last:border-0"><td className="td pl-0">{cfg.tiers[k].label}</td><td className="td">{cfg.tiers[k].tier}</td><td className="td">{cfg.tiers[k].multiplier.toFixed(2)}</td><td className="td">{Math.round(cfg.tiers[k].statWeight * 100)}%</td></tr>)}</tbody></table>
      <P>Conference and state adjustments sit on top of the multiplier: the SEC adds {cfg.conferences.SEC.adj.toFixed(2)}, Texas adds {cfg.stateAdjustments.TX.toFixed(2)}, Minnesota changes it by {cfg.stateAdjustments.MN.toFixed(2)}. Exit velocity, pitch shape and speed are never discounted, because they do not depend on the opponent.</P>
      <P>Age for class adds {cfg.agePointsPerYear} points per year young and removes the same per year old, up to {cfg.ageCapPoints}. Half of that goes into FV.</P>
    </>,
    risk: <>
      <P>The bar shows the 10th to 90th percentile of the FV projection. Its width starts from the type of player: high school pitchers are widest and college hitters narrowest. Missing data, a draft that is years away and poor durability all widen it.</P>
      <P>The risk-adjusted toggle shrinks value above 35 according to how often similar players reach the majors:</P>
      <table className="w-full text-[13px]"><thead><tr className="border-b border-line"><th className="th pl-0">Reached MLB, 1996 to 2011 drafts</th>{[1, 2, 3, 4, 5].map((r) => <th key={r} className="th">Round {r}</th>)}</tr></thead>
        <tbody>{Object.entries(DEBUT_COUNTS).map(([k, v]) => <tr key={k} className="border-b border-line last:border-0"><td className="td pl-0">{k}</td>{v.map(([a, b], i) => <td key={i} className="td">{Math.round((a / b) * 100)}%</td>)}</tr>)}</tbody></table>
      <P>Source: <a className="text-accent underline" href="https://sabr.org/journal/article/the-chances-of-a-drafted-baseball-player-making-the-major-leagues-a-quantitative-study" target="_blank" rel="noreferrer">SABR's study of drafted players</a>. Evaluators who differ by {DISSENT_POINTS} or more FV points put a player in the review list.</P>
    </>,
    fit: <>
      <P>Each archetype has its own weights and a few minimum grades. A slugger profile is mostly power and walks. A leverage reliever is mostly velocity and whiffs, with no penalty for a missing third pitch.</P>
      <F>{`fit = (weighted future grade - 35) / 30, as a percentage
    - 1.5 points of fit per grade point below a minimum
    x 0.6 if the player is at another position
    x 0.5 if a lefty profile throws right-handed`}</F>
      <P>Fit needs at least half of the profile's weight to be graded.</P>
    </>,
    comps: <>
      <P>Future tools, height and weight become z-scores against a pool of about 85 big leaguers. Cosine similarity then finds the players with the same shape: what stands out, and what does not.</P>
      <P>Ceiling, median and floor come from the player's own projection. The names attached are the closest comps whose careers landed near each grade, so they illustrate the number and do not set it.</P>
      <P>The tool grades for the big leaguers are editorial approximations, not published scouting reports.</P>
    </>,
    warroom: <>
      <P>A club's pool is the sum of its slot values in the first ten rounds. It can go 5% over and pay a 75% tax on the overage. Beyond that it loses future picks.</P>
      <F>{`price = slot value at the industry rank x leverage
value = $20M x 2 ^ ((FV - 55) / 4.5), moved up to 15% by team need
slot  = 2026 published value for the same overall pick`}</F>
      <P>The optimizer looks for the set of picks with the most value that the pool can pay for. Most players are gone within about 12% of their industry rank. High school players asking for 25% or more above slot can slide to 1.8 times it, which is how clubs land them later.</P>
      <P>The 2027 order is a projection. There has been no lottery, and the labor talks could change the draft rules. Compensation and competitive-balance picks are not included, so pools are lower than the final ones will be.</P>
    </>,
    data: <>
      <P>The demo board is fictional: 59 invented players at real colleges and invented high schools. The draft prospects are real, from public box scores and MLB's own draft lists. They have no tracking data, so FV is graded on translated stats with a wide range.</P>
      <table className="w-full text-[13px]"><thead><tr className="border-b border-line">{['Pipeline step', 'Status', 'Source', 'Last good run'].map((h) => <th key={h} className="th first:pl-0">{h}</th>)}</tr></thead>
        <tbody>{Object.entries(PIPELINE_STEPS).map(([k, v]: [string, StepStatus]) => <tr key={k} className="border-b border-line last:border-0"><td className="td pl-0">{STEP_LABEL[k] ?? k}</td><td className="td"><Tag tone={v.status === 'ok' ? 'good' : 'warn'}>{v.status === 'ok' ? 'Loaded' : v.status === 'stale' ? 'Older copy' : 'Not loaded'}</Tag></td><td className="td">{v.status === 'skipped' ? (v.reason ?? '') : v.source}</td><td className="td whitespace-nowrap">{v.at && v.status !== 'skipped' ? new Date(v.at).toLocaleDateString() : '-'}</td></tr>)}</tbody></table>
      <P>Refresh it with <code className="rounded bg-raised px-1">python -m data_pipeline.export_to_app</code>. High school and showcase spreadsheets go in <code className="rounded bg-raised px-1">data_pipeline/drop_in/</code>.</P>
    </>,
  };
  return (
    <Modal onClose={() => help(null)} title={<h2 className="text-lg font-bold">How this score works</h2>}>
      <div className="mb-4 flex flex-wrap gap-1.5" role="group" aria-label="Topic">{Object.entries(TOPICS).map(([k, v]) => <button key={k} type="button" aria-pressed={k === topic} className={`btn h-8 ${k === topic ? 'btn-primary' : ''}`} onClick={() => help(k)}>{v}</button>)}</div>
      {body[topic]}
    </Modal>
  );
}

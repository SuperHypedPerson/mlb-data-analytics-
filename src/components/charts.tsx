import { Legend, PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, CartesianGrid, LabelList, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis } from 'recharts';
import { COMPONENTS, componentsFor, type Grades } from '../models/archetypeEngine.ts';
import type { Component, Pitch, Position } from '../types.ts';

const tooltipStyle = { background: 'var(--surface)', border: '1px solid var(--line-strong)', borderRadius: 8, fontSize: 12, color: 'var(--ink)' };
const axisTick = { fill: 'var(--ink-2)', fontSize: 12 };

export function ToolRadar({ grades, position }: { grades: Grades; position: Position }) {
  const data = componentsFor(position).flatMap((c) => (grades[c] ? [{ tool: COMPONENTS[c].label, Present: Math.round(grades[c].p), Future: Math.round(grades[c].f) }] : []));
  if (data.length < 3) return <p className="py-10 text-center text-sm text-ink-3">No tool grades yet. This player has box-score stats only.</p>;
  return (
    <ResponsiveContainer width="100%" height={300}>
      <RadarChart data={data} outerRadius="76%">
        <PolarGrid stroke="var(--line)" />
        <PolarAngleAxis dataKey="tool" tick={axisTick} />
        <PolarRadiusAxis domain={[20, 80]} ticks={[35, 50, 65] as never} tick={{ fill: 'var(--ink-3)', fontSize: 11 }} axisLine={false} angle={90 - 180 / data.length} />
        <Radar name="Future" dataKey="Future" stroke="var(--s1)" strokeWidth={2} fill="var(--s1)" fillOpacity={0.12} isAnimationActive={false} />
        <Radar name="Present" dataKey="Present" stroke="var(--s2)" strokeWidth={2} strokeDasharray="5 3" fill="var(--s2)" fillOpacity={0.1} isAnimationActive={false} />
        <Tooltip contentStyle={tooltipStyle} />
        <Legend wrapperStyle={{ fontSize: 12 }} formatter={(v) => <span style={{ color: 'var(--ink-2)' }}>{v}</span>} />
      </RadarChart>
    </ResponsiveContainer>
  );
}

export const SERIES = [
  { color: 'var(--s1)', dash: undefined }, { color: 'var(--s2)', dash: '7 3' }, { color: 'var(--s3)', dash: '2 3' }, { color: 'var(--s4)', dash: '9 3 2 3' },
];

export function CompareRadar({ players }: { players: { name: string; grades: Grades; series: number }[] }) {
  const keys = (Object.keys(COMPONENTS) as Component[]).filter((c) => players.every((p) => p.grades[c]));
  if (keys.length < 3) return <p className="py-10 text-center text-sm text-ink-3">These players do not share enough graded tools to overlay.</p>;
  const data = keys.map((c) => ({ tool: COMPONENTS[c].label, ...Object.fromEntries(players.map((p) => [p.name, Math.round(p.grades[c]!.f)])) }));
  return (
    <ResponsiveContainer width="100%" height={330}>
      <RadarChart data={data} outerRadius="76%">
        <PolarGrid stroke="var(--line)" />
        <PolarAngleAxis dataKey="tool" tick={axisTick} />
        <PolarRadiusAxis domain={[20, 80]} ticks={[35, 50, 65] as never} tick={{ fill: 'var(--ink-3)', fontSize: 11 }} axisLine={false} angle={90 - 180 / data.length} />
        {players.map((p) => (
          <Radar key={p.name} name={p.name} dataKey={p.name} stroke={SERIES[p.series].color} strokeWidth={2} strokeDasharray={SERIES[p.series].dash} fill={SERIES[p.series].color} fillOpacity={0.06} isAnimationActive={false} />
        ))}
        <Tooltip contentStyle={tooltipStyle} />
        <Legend wrapperStyle={{ fontSize: 12 }} formatter={(v) => <span style={{ color: 'var(--ink-2)' }}>{v}</span>} />
      </RadarChart>
    </ResponsiveContainer>
  );
}

export function MovementChart({ arsenal }: { arsenal: Pitch[] }) {
  return (
    <ResponsiveContainer width="100%" height={260}>
      <ScatterChart margin={{ top: 14, right: 20, bottom: 18, left: 0 }}>
        <CartesianGrid stroke="var(--line)" />
        <XAxis type="number" dataKey="hb" domain={[-24, 24]} ticks={[-20, -10, 0, 10, 20]} tick={axisTick} stroke="var(--line-strong)" label={{ value: 'Horizontal break (in)', position: 'insideBottom', offset: -10, fill: 'var(--ink-3)', fontSize: 12 }} />
        <YAxis type="number" dataKey="ivb" domain={[-24, 24]} ticks={[-20, -10, 0, 10, 20]} tick={axisTick} stroke="var(--line-strong)" width={46} label={{ value: 'IVB (in)', angle: -90, position: 'insideLeft', offset: 12, fill: 'var(--ink-3)', fontSize: 12 }} />
        <ReferenceLine x={0} stroke="var(--line-strong)" />
        <ReferenceLine y={0} stroke="var(--line-strong)" />
        <Tooltip cursor={false} content={({ payload }) => {
          const p = payload?.[0]?.payload as Pitch | undefined;
          return p ? <div style={tooltipStyle} className="px-2.5 py-1.5"><b>{p.type}</b><br />{p.velo.toFixed(1)} mph, {p.spin} rpm<br />IVB {p.ivb}, HB {p.hb}<br />{p.usage}% usage, {p.whiff}% whiff</div> : null;
        }} />
        <Scatter data={arsenal} fill="var(--s1)" stroke="var(--surface)" strokeWidth={2} isAnimationActive={false} shape={(s: { cx?: number; cy?: number; payload?: Pitch }) => <circle cx={s.cx} cy={s.cy} r={6 + (s.payload?.usage ?? 0) / 10} fill="var(--s1)" fillOpacity={0.85} stroke="var(--surface)" strokeWidth={2} />}>
          <LabelList dataKey="type" position="top" offset={12} style={{ fill: 'var(--ink)', fontSize: 12, fontWeight: 600 }} />
        </Scatter>
      </ScatterChart>
    </ResponsiveContainer>
  );
}

import { ChevronLeft, ChevronRight, HelpCircle, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { LEVEL_LABEL } from '../format.ts';
import { roundGrade, type Evaluation } from '../models/archetypeEngine.ts';
import type { RiskLevel } from '../models/riskEngine.ts';
import type { SignabilityFlag } from '../models/warRoom.ts';
import { useStore } from '../state/store.tsx';
import type { Level, Prospect } from '../types.ts';

/** The 20-80 colour bands. Text is white or near-black, whichever reads better on the fill. */
export function gradeColor(grade: number): { bg: string; fg: string; word: string } {
  if (grade >= 70) return { bg: '#1D4ED8', fg: '#fff', word: 'Elite' };
  if (grade >= 60) return { bg: '#059669', fg: '#04130d', word: 'Plus' };
  if (grade >= 50) return { bg: '#D97706', fg: '#1a0f02', word: 'Average to above' };
  if (grade >= 40) return { bg: '#EA580C', fg: '#1c0a02', word: 'Below average' };
  return { bg: '#DC2626', fg: '#fff', word: 'Poor' };
}

export function GradeBadge({ grade, size = 'md', label }: { grade: number; size?: 'sm' | 'md' | 'lg'; label?: string }) {
  const g = roundGrade(grade);
  const c = gradeColor(g);
  const dim = { sm: 'h-5 min-w-7 text-xs rounded', md: 'h-7 min-w-9 text-sm rounded-md', lg: 'h-12 min-w-14 text-2xl rounded-lg' }[size];
  return (
    <span className={`inline-flex items-center justify-center px-1.5 font-bold tabular-nums ${dim}`} style={{ background: c.bg, color: c.fg }}
      title={`${label ? `${label}: ` : ''}${grade.toFixed(1)}, ${c.word.toLowerCase()}`}>
      {g}
    </span>
  );
}

const LEVEL_STYLE: Record<Level, string> = {
  NCAA_D1: 'bg-blue-100 text-blue-900 dark:bg-blue-950 dark:text-blue-200', NCAA_D2: 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200',
  NCAA_D3: 'bg-cyan-100 text-cyan-900 dark:bg-cyan-950 dark:text-cyan-200', JUCO: 'bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-200',
  HS_PREP: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200', CAPE_COD: 'bg-teal-100 text-teal-900 dark:bg-teal-950 dark:text-teal-200',
  SHOWCASE: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
};
export function LevelPill({ level }: { level: Level }) {
  return <span className={`inline-block rounded-full px-2 py-px text-[11px] font-semibold whitespace-nowrap ${LEVEL_STYLE[level]}`}>{LEVEL_LABEL[level]}</span>;
}
/** Every level the player has stats at, primary level first. */
export const levelsOf = (p: Prospect): Level[] => [...new Set([p.level, ...p.lines.map((l) => l.level)])];

type Tone = 'good' | 'warn' | 'bad' | 'plain' | 'accent';
const TONE: Record<Tone, string> = {
  good: 'bg-good-soft text-good', warn: 'bg-warn-soft text-warn', bad: 'bg-bad-soft text-bad', plain: 'bg-raised text-ink-2', accent: 'bg-accent-soft text-accent',
};
export const Tag = ({ tone = 'plain', children, title }: { tone?: Tone; children: ReactNode; title?: string }) => (
  <span title={title} className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium whitespace-nowrap ${TONE[tone]}`}>{children}</span>
);
export const RISK_TONE: Record<RiskLevel, Tone> = { Low: 'good', Moderate: 'plain', High: 'warn', Extreme: 'bad' };
export const SIGN_TONE: Record<SignabilityFlag, Tone> = { Underslot: 'good', Slot: 'plain', Overslot: 'warn' };
export const DissentTag = ({ spread }: { spread: number }) => (
  <Tag tone="bad" title="Evaluators disagree by 10 or more FV points"><TriangleAlert size={12} />{Math.round(spread)}-pt split</Tag>
);

const scale = (g: number) => ((g - 20) / 60) * 100;

const Tick = ({ at, h, w, color }: { at: number; h: number; w: number; color: string }) => (
  <span className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ left: `${at}%`, height: h, width: w, background: color }} />
);

/** Raw line judged as if it came from a Power 4 conference, then the same line after translation. */
export function TranslationShift({ raw, d1e, wide }: { raw: number | null; d1e: number | null; wide?: boolean }) {
  if (raw == null || d1e == null) return <span className="text-xs text-ink-3">No stats</span>;
  const [from, to] = [scale(raw), scale(d1e)];
  const Head = to < from ? ChevronLeft : ChevronRight;
  return (
    <div className="flex items-center gap-2" role="img" aria-label={`Raw score ${raw.toFixed(0)}, translated ${d1e.toFixed(0)}`} title={`Raw ${raw.toFixed(1)}, translated ${d1e.toFixed(1)}`}>
      <span className="w-5 text-right text-xs text-ink-3 tabular-nums">{Math.round(raw)}</span>
      <span className={`relative h-4 ${wide ? 'flex-1' : 'w-24'}`}>
        <span className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-track" />
        <span className="absolute top-1/2 h-[3px] -translate-y-1/2" style={{ left: `${Math.min(from, to)}%`, width: `${Math.abs(to - from)}%`, background: 'var(--s1)', opacity: 0.5 }} />
        <Tick at={from} h={8} w={8} color="var(--neutral-mark)" />
        {Math.abs(to - from) > 9
          ? <Head size={18} strokeWidth={3} className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2" style={{ left: `${to}%`, color: 'var(--s1)' }} />
          : <Tick at={to} h={14} w={4} color="var(--s1)" />}
      </span>
      <span className="w-5 text-sm font-semibold tabular-nums">{Math.round(d1e)}</span>
    </div>
  );
}

/** 10th to 90th percentile of the FV projection, with the middle marked. */
export function RangeWhisker({ ev, wide, axis }: { ev: Pick<Evaluation, 'low' | 'high' | 'fv'>; wide?: boolean; axis?: boolean }) {
  const [a, m, b] = [ev.low, ev.fv, ev.high].map(scale);
  return (
    <div className={wide ? 'w-full' : 'w-28'}>
      <div className="relative h-4" role="img" aria-label={`Projection from ${Math.round(ev.low)} to ${Math.round(ev.high)}, middle ${Math.round(ev.fv)}`}
        title={`10th percentile ${ev.low.toFixed(0)}, median ${ev.fv.toFixed(0)}, 90th percentile ${ev.high.toFixed(0)}`}>
        <span className="absolute inset-x-0 top-1/2 h-px bg-line-strong" />
        <span className="absolute top-1/2 h-1.5 -translate-y-1/2" style={{ left: `${a}%`, width: `${b - a}%`, background: 'var(--s1)', opacity: 0.28 }} />
        <Tick at={a} h={10} w={2} color="var(--s1)" /><Tick at={b} h={10} w={2} color="var(--s1)" /><Tick at={m} h={14} w={4} color="var(--s1)" />
      </div>
      {axis && <div className="relative mt-0.5 h-4 text-[11px] text-ink-3 tabular-nums">{[20, 35, 50, 65, 80].map((x) => <span key={x} className="absolute -translate-x-1/2" style={{ left: `${scale(x)}%` }}>{x}</span>)}</div>}
    </div>
  );
}

export function Meter({ value, max = 100, color = 'var(--s1)', label }: { value: number; max?: number; color?: string; label: string }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-track" role="img" aria-label={label} title={label}>
      <div className="h-full rounded-full transition-[width]" style={{ width: `${Math.max(0, Math.min(100, (value / max) * 100))}%`, background: color }} />
    </div>
  );
}

export function HelpButton({ topic, label }: { topic: string; label: string }) {
  const { help } = useStore();
  return <button type="button" aria-label={label} title={label} onClick={() => help(topic)} className="rounded p-0.5 text-ink-3 hover:text-accent"><HelpCircle size={15} /></button>;
}

export function Section({ title, help, children, aside }: { title: string; help?: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="card p-4">
      <div className="mb-3 flex min-h-7 flex-wrap items-center gap-1.5">
        <h3 className="text-[15px] font-semibold">{title}</h3>
        {help && <HelpButton topic={help} label={`How ${title.toLowerCase()} works`} />}
        {aside && <div className="ml-auto">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

export function Slider({ label, hint, value, min, max, step, onChange, format, changed }: {
  label: string; hint?: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; format?: (v: number) => string; changed?: boolean;
}) {
  return (
    <label className="block">
      <span className="flex items-baseline justify-between gap-2">
        <span className="text-[13px] font-medium">{label}{changed && <span className="ml-1.5 text-xs text-accent">edited</span>}</span>
        <span className="text-[13px] font-semibold tabular-nums">{format ? format(value) : value}</span>
      </span>
      <input type="range" className="mt-1 w-full" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} />
      {hint && <span className="block text-xs text-ink-3">{hint}</span>}
    </label>
  );
}

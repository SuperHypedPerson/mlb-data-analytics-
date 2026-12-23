import { BookOpen, FlaskConical, GitCompareArrows, Target, ListOrdered, Moon, ShieldHalf, Sun } from 'lucide-react';
import { HowItWorks } from './components/HowItWorks.tsx';
import { DRAFT_MODEL, PROSPECTS, SOURCE_LABEL } from './data/sources.ts';
import { useStore, type View } from './state/store.tsx';
import type { Source } from './types.ts';
import { BigBoard } from './views/BigBoard.tsx';
import { Compare } from './views/Compare.tsx';
import { DraftOdds } from './views/DraftOdds.tsx';
import { ProspectDrawer } from './views/ProspectDrawer.tsx';
import { ScoutingLab } from './views/ScoutingLab.tsx';
import { WarRoom } from './views/WarRoom.tsx';

const NAV: { view: View; label: string; Icon: typeof ListOrdered }[] = [
  { view: 'odds', label: 'Draft Odds', Icon: Target },
  { view: 'board', label: 'Big Board', Icon: ListOrdered }, { view: 'lab', label: 'Scouting Lab', Icon: FlaskConical },
  { view: 'warroom', label: 'War Room', Icon: ShieldHalf }, { view: 'compare', label: 'Compare', Icon: GitCompareArrows },
];

const NOTE: Record<Source, string> = {
  demo: 'Every player on this board is fictional.',
  prospects: DRAFT_MODEL ? `Real players eligible for the ${DRAFT_MODEL.draft} draft whose records resemble past picks. Chances are estimates from ${DRAFT_MODEL.season} stats, not scouting reports.` : '',
  amateur: 'Players from your own CSV files.',
};

export function App() {
  const s = useStore();
  const picked = s.compare.filter((id) => s.byId.has(id)).length;
  const openRow = s.openId ? s.byId.get(s.openId) : undefined;
  return (
    <>
      <header className="sticky top-0 z-20 border-b border-line bg-surface">
        <div className="mx-auto flex max-w-[1480px] flex-wrap items-center gap-x-5 gap-y-2 px-4 py-2.5">
          <h1 className="flex items-center gap-2.5 text-lg font-extrabold tracking-tight"><span className="ml-1 size-4 rotate-45 rounded-[3px] bg-[#1D4ED8] dark:bg-accent" aria-hidden />DiamondOS</h1>
          <nav className="order-last flex w-full gap-1 overflow-x-auto md:order-none md:w-auto" aria-label="Main">
            {NAV.map(({ view, label, Icon }) => (
              <button key={view} type="button" aria-current={s.view === view ? 'page' : undefined} onClick={() => s.go(view)}
                className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold whitespace-nowrap ${s.view === view ? 'bg-accent-soft text-accent' : 'text-ink-2 hover:bg-raised'}`}>
                <Icon size={15} />{label}{view === 'compare' && picked > 0 && <span className="rounded-full bg-accent px-1.5 text-[11px] text-on-accent">{picked}</span>}
              </button>
            ))}
          </nav>
          <div className="flex flex-wrap max-sm:w-full sm:ml-auto items-center gap-2">
            <label className="flex h-9 items-center gap-1.5 text-[13px]"><input type="checkbox" className="size-4 accent-(--accent)" checked={s.riskAdjusted} onChange={(e) => s.set({ riskAdjusted: e.target.checked })} />Risk-adjusted</label>
            <select className="field" aria-label="Player pool" value={s.source} onChange={(e) => s.set({ source: e.target.value as Source })}>
              {(Object.keys(SOURCE_LABEL) as Source[]).map((k) => <option key={k} value={k} disabled={!PROSPECTS[k].length}>{SOURCE_LABEL[k]} ({PROSPECTS[k].length})</option>)}
            </select>
            <button type="button" className="btn" onClick={() => s.help('fv')}><BookOpen size={15} /><span className="hidden lg:inline">How this score works</span><span className="sr-only lg:hidden">How this score works</span></button>
            <button type="button" className="btn w-9 px-0 max-sm:absolute max-sm:top-2 max-sm:right-4" aria-label={s.theme === 'dark' ? 'Use light theme' : 'Use dark theme'} onClick={() => s.set({ theme: s.theme === 'dark' ? 'light' : 'dark' })}>{s.theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}</button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-[1480px] px-4 py-4">
        <p className="mb-3 text-[13px] text-ink-2">{NOTE[s.source]}</p>
        {s.view === 'board' && <BigBoard key={s.source} />}
        {s.view === 'odds' && <DraftOdds />}
        {s.view === 'lab' && <ScoutingLab />}
        {s.view === 'warroom' && <WarRoom />}
        {s.view === 'compare' && <Compare />}
      </main>
      {openRow && <ProspectDrawer key={openRow.p.id} row={openRow} />}
      {s.helpTopic && <HowItWorks />}
    </>
  );
}

import type { Level, Prospect, Verdict } from './types.ts';

export const money = (x: number) => {
  const a = Math.abs(x), sign = x < 0 ? '-' : '';
  return a >= 1e6 ? `${sign}$${(a / 1e6).toFixed(2)}M` : `${sign}$${Math.round(a / 1e3)}K`;
};
export const percent = (x: number) => `${Math.round(x * 100)}%`;
export const VERDICT: Record<Verdict, { label: string; tone: 'good' | 'warn' | 'plain' }> = {
  likely: { label: 'Likely drafted', tone: 'good' }, bubble: { label: 'On the bubble', tone: 'warn' }, unlikely: { label: 'Probably not', tone: 'plain' },
};
/** The model never earns a flat 100%. */
export const chance = (x: number) => (x > 0.99 ? '99%+' : percent(x));
/** MLB codes its extra picks: 'CB-A' is a competitive balance round, '2C' a compensation pick after round 2. */
export function roundLabel(round: string): string {
  if (/^\d+$/.test(round)) return `Round ${round}`;
  if (round.startsWith('CB-')) return `Competitive Balance ${round.slice(3)}`;
  if (/^\dC$/.test(round)) return `Compensation pick, round ${round[0]}`;
  if (round.startsWith('SUP-')) return `Supplemental pick, round ${round.slice(4)}`;
  return round === 'PPI' ? 'Prospect promotion pick' : `Extra pick (${round})`;
}
export const height = (inches?: number) => (inches ? `${Math.floor(inches / 12)}'${inches % 12}"` : null);
export const LEVEL_LABEL: Record<Level, string> = {
  NCAA_D1: 'NCAA D1', NCAA_D2: 'NCAA D2', NCAA_D3: 'NCAA D3', JUCO: 'JUCO', HS_PREP: 'HS PREP', CAPE_COD: 'CAPE COD', SHOWCASE: 'SHOWCASE',
};

const THREE = new Set(['avg', 'obp', 'slg', 'iso']);
export const stat = (name: string, x: number) =>
  THREE.has(name) ? x.toFixed(3).replace(/^0/, '') : name.endsWith('Pct') ? `${x.toFixed(1)}%` : x.toFixed(2);
export const STAT_LABEL: Record<string, string> = {
  avg: 'AVG', obp: 'OBP', slg: 'SLG', iso: 'ISO', kPct: 'K%', bbPct: 'BB%', era: 'ERA', fip: 'FIP', whip: 'WHIP',
};

export const METRICS: Record<string, { label: string; unit?: string; digits: number }> = {
  ev90: { label: 'EV90', unit: 'mph', digits: 1 }, maxEv: { label: 'Max EV', unit: 'mph', digits: 1 }, batSpeed: { label: 'Bat speed', unit: 'mph', digits: 1 },
  attackAngle: { label: 'Attack angle', unit: '°', digits: 1 }, barrelPct: { label: 'Barrel', unit: '%', digits: 1 }, pullAirPct: { label: 'Pull air', unit: '%', digits: 1 },
  hrFb: { label: 'HR/FB', unit: '%', digits: 1 }, contactPct: { label: 'Contact', unit: '%', digits: 1 }, zContactPct: { label: 'Z-Contact', unit: '%', digits: 1 },
  whiffPct: { label: 'Whiff', unit: '%', digits: 1 }, chasePct: { label: 'Chase', unit: '%', digits: 1 }, sprintSpeed: { label: 'Sprint speed', unit: 'ft/s', digits: 1 },
  sixty: { label: '60-yard', unit: 's', digits: 2 }, homeToFirst: { label: 'Home to 1B', unit: 's', digits: 2 }, popTime: { label: 'Pop time', unit: 's', digits: 2 },
  infVelo: { label: 'Infield velo', unit: 'mph', digits: 1 }, ofVelo: { label: 'Outfield velo', unit: 'mph', digits: 1 },
  fbVeloAvg: { label: 'FB velo', unit: 'mph', digits: 1 }, fbVeloMax: { label: 'FB max', unit: 'mph', digits: 1 }, ivb: { label: 'IVB', unit: 'in', digits: 1 },
  hbAbs: { label: 'HB', unit: 'in', digits: 1 }, spinRate: { label: 'Spin rate', unit: 'rpm', digits: 0 }, spinEff: { label: 'Spin efficiency', unit: '%', digits: 0 },
  spinAxis: { label: 'Spin axis', unit: '°', digits: 0 }, vaa: { label: 'VAA', unit: '°', digits: 1 }, extension: { label: 'Extension', unit: 'ft', digits: 1 },
  releaseHeight: { label: 'Release height', unit: 'ft', digits: 1 }, zonePct: { label: 'Zone', unit: '%', digits: 1 }, strikePct: { label: 'Strike', unit: '%', digits: 1 },
  fpsPct: { label: 'First-pitch strike', unit: '%', digits: 1 }, cswPct: { label: 'CSW', unit: '%', digits: 1 },
};
export const metric = (key: string, x: number) => {
  const m = METRICS[key];
  return `${x.toFixed(m.digits)}${m.unit === '%' || m.unit === '°' ? '' : ' '}${m.unit ?? ''}`;
};
export const initials = (name: string) => name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('');
export const schoolLine = (p: Prospect) => [p.school, p.conference ?? p.state].filter(Boolean).join(', ');
export const ordinal = (n: number) => {
  const t = n % 100;
  return `${n}${t > 10 && t < 14 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;
};

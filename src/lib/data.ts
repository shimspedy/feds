import military from '../data/military.json';
import fws from '../data/fws.json';
import perdiem from '../data/perdiem.json';
import agencies from '../data/agencies.json';

export type GradeTable = {
  code: string;
  heading: string;
  name: string | null;
  pct: number | null;
  increase: number | null;
  effective: string | null;
  grades: Record<string, number[]>;
  capped?: string[];
};
export type PlanYear = {
  plan: 'gs' | 'leo' | 'gw';
  year: number;
  increase: number | null;
  effective: string;
  source: string;
  tables: Record<string, GradeTable>;
};
export type ExecYear = {
  year: number;
  source: string;
  executiveSchedule: Record<string, number>;
  ses: { min: number; maxCertified: number; maxUncertified: number | null } | null;
  slst: { min: number; maxCertified: number; maxUncertified: number | null } | null;
};

const byYear = <T extends { year: number }>(mods: Record<string, { default: T }>) =>
  Object.values(mods)
    .map((m) => m.default)
    .sort((a, b) => a.year - b.year);

export const gsYears = byYear<PlanYear>(import.meta.glob('../data/gs/*.json', { eager: true }));
export const leoYears = byYear<PlanYear>(import.meta.glob('../data/leo/*.json', { eager: true }));
export const gwYears = byYear<PlanYear>(import.meta.glob('../data/gw/*.json', { eager: true }));
export const execYears = byYear<ExecYear>(import.meta.glob('../data/exec/*.json', { eager: true }));

// "Current" is the newest year whose January effective date has arrived;
// tables OPM posts in December for next year are shown as upcoming.
const today = new Date();
export const currentOf = <T extends { year: number }>(years: T[]) =>
  [...years].reverse().find((y) => y.year <= today.getFullYear()) ?? years[years.length - 1];
export const upcomingOf = <T extends { year: number }>(years: T[]) =>
  years.find((y) => y.year > today.getFullYear()) ?? null;

export const gs = currentOf(gsYears);
export const leo = currentOf(leoYears);
export const gw = currentOf(gwYears);
export const exec = currentOf(execYears);
export { military, fws, perdiem, agencies };

// Names: the newest table that names a code wins, so older all-caps headings
// and renamed areas show the current name.
const nameIndex: Record<string, string> = {};
for (const y of [...gsYears].reverse())
  for (const [c, t] of Object.entries(y.tables)) if (t.name && !nameIndex[c]) nameIndex[c] = t.name;
nameIndex.GS = 'Base General Schedule (no locality pay)';
nameIndex.RUS = 'Rest of U.S.';
nameIndex.AK ??= 'State of Alaska';
nameIndex.HI ??= 'State of Hawaii';
nameIndex.GL = 'LEO special base rates (no locality pay)';
nameIndex.GX = 'LEO base rates';
nameIndex.GW = 'Wildland firefighter special base rates (no locality pay)';
export const localityName = (code: string) => nameIndex[code] ?? code;

export const localityCodes = (y: PlanYear = gs) =>
  Object.keys(y.tables)
    .filter((c) => !['GS', 'GL', 'GX', 'GW'].includes(c))
    .sort((a, b) => localityName(a).localeCompare(localityName(b)));

export const STATES: Record<string, string> = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut',
  DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois',
  IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland',
  MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana',
  NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York',
  NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania',
  RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah',
  VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
  PR: 'Puerto Rico', GU: 'Guam', VI: 'U.S. Virgin Islands', AS: 'American Samoa', MP: 'Northern Mariana Islands',
};

/** States a locality's name lists (e.g. "…, DC-MD-VA-WV-PA"). */
export const localityStates = (code: string): string[] => {
  if (code === 'AK') return ['AK'];
  if (code === 'HI') return ['HI'];
  const m = localityName(code).match(/,\s*([A-Z]{2}(?:-[A-Z]{2})*)\s*$/);
  return m ? m[1].split('-') : [];
};

/** GS localities that touch a state, from DoD's county finder (exact) plus OPM names. */
export const localitiesForState = (st: string): string[] => {
  const set = new Set<string>();
  for (const c of fws.counties as { state: string; locality: string }[])
    if (c.state === st && nameIndex[c.locality]) set.add(c.locality);
  for (const code of localityCodes()) if (localityStates(code).includes(st)) set.add(code);
  return [...set].sort((a, b) => (a === 'RUS' ? 1 : b === 'RUS' ? -1 : localityName(a).localeCompare(localityName(b))));
};

/** Counties DoD's finder places in each GS locality (covers every state with federal wage-grade work). */
export const countiesByLocality = (() => {
  const out: Record<string, { state: string; county: string }[]> = {};
  for (const c of fws.counties as { state: string; county: string; locality: string }[]) {
    if (/^Excludes /i.test(c.county)) continue;
    (out[c.locality] ??= []).push({ state: c.state, county: c.county });
  }
  return out;
})();

export const usd = (n: number, cents = false) =>
  n.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: cents ? 2 : 0,
    maximumFractionDigits: cents ? 2 : 0,
  });
export const hourly = (annual: number) => Math.round((annual / 2087) * 100) / 100;
export const pct = (n: number | null) => (n == null ? '—' : `${n.toFixed(2).replace(/\.?0+$/, '')}%`);
export const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
export const GRADES = Array.from({ length: 15 }, (_, i) => String(i + 1));
export const STEPS = Array.from({ length: 10 }, (_, i) => i + 1);

/** JSON for inline <script> blocks: escapes "<" so fetched text can't close the tag. */
export const safeJson = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c');

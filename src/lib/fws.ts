import { fws, localityName, STATES } from './data';

export type FwsArea = {
  code: string;
  base: string;
  name: string;
  variant: boolean;
  active: boolean;
  monroney?: boolean;
  effective: string | null;
  survey: string;
  WG: Record<string, number[]>;
  WL: Record<string, number[]>;
  WS: Record<string, number[]>;
};
export type County = { state: string; county: string; area: string; schedule: string; locality: string };

export const areas = fws.areas as Record<string, FwsArea>;
export const counties = fws.counties as County[];
export const active = Object.values(areas).filter((a) => a.active);

export const countiesFor = (code: string) => counties.filter((c) => c.schedule === code && !/^Excludes /i.test(c.county));
export const statesFor = (code: string) => [...new Set(counties.filter((c) => c.schedule === code).map((c) => c.state))];
export const localitiesFor = (code: string) => [...new Set(counties.filter((c) => c.schedule === code).map((c) => c.locality))];

/** "State of Alaska (Anchorage locality)" style label for alternate schedules. */
export const label = (a: FwsArea) => {
  if (!a.variant) return a.name;
  const locs = localitiesFor(a.code).map((l) => localityName(l).split(',')[0]);
  return `${a.name}, ${locs.length ? locs.join(' / ') + ' counties' : 'alternate schedule'}`;
};
export const effDate = (a: FwsArea) =>
  a.effective
    ? new Date(a.effective + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
    : 'unknown';
export const fwsStates = Object.keys(STATES).filter((s) => counties.some((c) => c.state === s));

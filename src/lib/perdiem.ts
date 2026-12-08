import { perdiem, STATES } from './data';
export type Row = { state: string; city: string; county: string; season: string; lodging: number; mie: number };
export type FY = { fy: number; source: string; effective: string; standard: { lodging: number; mie: number }; rows: Row[] };
const all = Object.values(perdiem as Record<string, FY>)
  .filter((f) => typeof f === 'object' && 'fy' in f).sort((a, b) => b.fy - a.fy);
const now = new Date();
const curFy = now.getUTCMonth() >= 9 ? now.getUTCFullYear() + 1 : now.getUTCFullYear();
export const current = all.find((f) => f.fy <= curFy) ?? all[0];
export const next = all.find((f) => f.fy > current.fy) ?? null;
export const previous = all.find((f) => f.fy === current.fy - 1) ?? null;
// M&IE breakdown and first/last day (75%) from GSA's M&IE table.
export const MIE: Record<number, { b: number; l: number; d: number; inc: number; fl: number }> = (perdiem as any).mie ?? {
  68: { b: 16, l: 19, d: 28, inc: 5, fl: 51 },
  74: { b: 18, l: 20, d: 31, inc: 5, fl: 55.5 },
  80: { b: 20, l: 22, d: 33, inc: 5, fl: 60 },
  86: { b: 22, l: 23, d: 36, inc: 5, fl: 64.5 },
  92: { b: 23, l: 26, d: 38, inc: 5, fl: 69 },
};

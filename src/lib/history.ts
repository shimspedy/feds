// Year-over-year series built from the OPM tables, shared by chart pages.
import { gsYears, leoYears, localityName, type PlanYear } from './data';

/** Across-the-board GS raise for each year; 2011–2013 were frozen (0%). */
export const atbRaise = (y: PlanYear) => {
  const h = y.tables.GS?.heading ?? '';
  if (/FROZEN/i.test(h)) return 0;
  const m = h.match(/([\d.]+)% General Schedule Increase/i);
  return m ? Number(m[1]) : null;
};

export const years = gsYears.map((y) => y.year);
export const raises = gsYears.map((y) => ({ year: y.year, atb: atbRaise(y), frozen: /FROZEN/i.test(y.tables.GS?.heading ?? '') }));

/** Locality rate per year for a code (null where the area didn't exist). */
export const localityHistory = (code: string, plan: PlanYear[] = gsYears) =>
  plan.map((y) => (y.tables[code]?.pct ?? null));

/** Pay at a grade/step per year for a code. */
export const payHistory = (code: string, grade: string, step = 1, plan: PlanYear[] = gsYears) =>
  plan.map((y) => y.tables[code]?.grades[grade]?.[step - 1] ?? null);

/** Cumulative growth of GS-1 step 1 base pay, as a check on compounding. */
export const cumulative = (from: number, to: number) => {
  const a = gsYears.find((y) => y.year === from)?.tables.GS.grades['1'][0];
  const b = gsYears.find((y) => y.year === to)?.tables.GS.grades['1'][0];
  return a && b ? (b / a - 1) * 100 : null;
};

export const shortName = (code: string) => localityName(code).split(',')[0].replace(/–/g, '-').split('-').slice(0, 2).join('-');
export { leoYears };
